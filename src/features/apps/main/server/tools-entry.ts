import { z } from 'zod'
import type { AgentAnswer, ToolContext, ToolDef } from '@renshi/app-sdk/server'
import type { ListedTool, ToolListing, ToolOutcome } from './remote'

/**
 * The tools of an app's own servers, inside its program (`host-entry.ts`): `tool()` of `@renshi/server` marks them, the
 * listing is made of the marked exports of each server's module, and a call checks its input with the tool's own zod
 * schema before `run`. Plain Node with zod: tested without a child.
 */

/** What `tool()` puts on a tool, so that an export that only looks like one is told apart. */
const MARK = Symbol.for('renshi.tool')

/** A tool's name for the agents: what MCP clients take (Codex turns `-` into `_`, so none). */
const TOOL_NAME = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/

type AnyTool = ToolDef<z.ZodType, unknown>
/** By server, by name. */
export type Tools = Map<string, Map<string, AnyTool>>

/** `tool()` of `@renshi/server`: the definition as it was given, marked. */
export function ownTool<Input extends { _output: unknown }, Result>(def: ToolDef<Input, Result>): ToolDef<Input, Result> {
  return Object.defineProperty({ ...def }, MARK, { value: true }) as ToolDef<Input, Result>
}

const isTool = (value: unknown): value is AnyTool => !!value && typeof value === 'object' && (value as Record<symbol, unknown>)[MARK] === true
/** A page's path for `ToolDef.page`: a route without params (`:id`), splats or a query. */
const PAGE_PATH = /^\/[A-Za-z0-9._~\-/]*$/

/** Who may call a tool (`ToolDef.visibility`): both when it says nothing. */
const callableBy = (def: AnyTool, caller: ToolContext['caller']['kind']) => !def.visibility || def.visibility.includes(caller === 'agent' ? 'model' : 'app')

const looksLikeTool = (value: unknown) => !!value && typeof value === 'object' && 'run' in value && 'input' in value

/** The marked exports of each server's module, with what is wrong in them. */
export function listTools(servers: unknown): { tools: Tools; listing: Record<string, ToolListing> } {
  const tools: Tools = new Map()
  const listing: Record<string, ToolListing> = {}
  for (const [server, module] of Object.entries(servers && typeof servers === 'object' ? servers : {})) {
    const own = new Map<string, AnyTool>()
    const listed: ListedTool[] = []
    const problems: string[] = []
    for (const [name, value] of Object.entries((module ?? {}) as Record<string, unknown>)) {
      if (!isTool(value)) {
        if (looksLikeTool(value)) problems.push(`${name} is not made with tool() of @renshi/server: the agents do not get it.`)
        continue
      }
      const problem = toolProblem(name, value)
      if (problem) {
        problems.push(`${name}: ${problem}`)
        continue
      }
      let inputSchema: Record<string, unknown>
      try {
        inputSchema = z.toJSONSchema(value.input, { io: 'input', target: 'draft-07', unrepresentable: 'any' }) as Record<string, unknown>
      } catch (err) {
        problems.push(`${name}: its input cannot be said as JSON Schema (${err instanceof Error ? err.message : String(err)}).`)
        continue
      }
      delete inputSchema.$schema
      if (inputSchema.type !== 'object') {
        problems.push(`${name}: its input must be a z.object(…).`)
        continue
      }
      own.set(name, value)
      listed.push({
        name,
        ...(typeof value.title === 'string' && value.title.trim() && { title: value.title.trim() }),
        description: value.description,
        ...(value.readOnly === true && { readOnly: true }),
        asks: value.asks ?? (value.readOnly === true ? 'never' : 'each'),
        inputSchema,
        // SDK 1.6: the page that shows its call in a chat, who may call it, whether its answer is others' words.
        ...(value.page && { page: value.page }),
        ...(value.visibility && { visibility: [...new Set(value.visibility)] }),
        ...(value.untrusted === true && { untrusted: true })
      })
    }
    tools.set(server, own)
    listing[server] = { tools: listed, problems }
  }
  return { tools, listing }
}

function toolProblem(name: string, def: AnyTool): string | undefined {
  if (!TOOL_NAME.test(name)) return 'a tool’s name is of letters, digits and _, at most 64.'
  if (typeof def.description !== 'string' || !def.description.trim()) return 'it has no description: the agents read it to know when to call it.'
  if (typeof def.run !== 'function') return 'it has no run function.'
  if (def.forAgent !== undefined && typeof def.forAgent !== 'function') return 'forAgent must be a function.'
  if (def.asks !== undefined && !['never', 'each', 'command', 'always'].includes(def.asks)) return "asks is 'never', 'each', 'command' or 'always'."
  if (def.page !== undefined && (typeof def.page !== 'string' || !PAGE_PATH.test(def.page)))
    return "page is a path of the app without params or a query ('/agent/review'): the page reads the call with useToolCall()."
  if (def.visibility !== undefined && (!Array.isArray(def.visibility) || !def.visibility.length || def.visibility.some((v) => v !== 'model' && v !== 'app')))
    return "visibility is a list of 'model' (the agent) and 'app' (the app's pages), not empty."
  if (def.untrusted !== undefined && def.untrusted !== true) return 'untrusted is true or left out.'
  if (!(def.input instanceof z.ZodType)) return "its input is not a zod schema (import { z } from 'zod')."
  return undefined
}

/** Why an input does not fit, in a line per problem. */
const inputError = (error: z.ZodError) =>
  `The input does not fit: ${error.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join('; ')}.`

/** What an agent reads of a result: `forAgent`'s, else the data as JSON. */
async function answerOf(def: AnyTool, result: unknown): Promise<AgentAnswer> {
  if (def.forAgent) return def.forAgent(result)
  return { text: result === undefined ? 'Done.' : JSON.stringify(result, null, 2) }
}

/**
 * One call: its input checked first, for a page as for an agent; a page gets the data, an agent the answer, and with it
 * the data when the tool has a page that shows its call in the chat (SDK 1.6). A tool not for that caller
 * (`visibility`) is refused before anything runs.
 */
export async function runTool(tools: Tools, server: string, name: string, input: unknown, context: ToolContext): Promise<ToolOutcome> {
  const def = tools.get(server)?.get(name)
  if (!def) throw new Error(`This app's server "${server}" has no tool "${name}".`)
  if (!callableBy(def, context.caller.kind)) throw new Error(context.caller.kind === 'agent' ? `The tool "${name}" is for the app's pages only.` : `The tool "${name}" is for the agent only.`)
  const parsed = def.input.safeParse(input ?? {})
  if (!parsed.success) throw new Error(inputError(parsed.error))
  const result = await def.run(parsed.data, context)
  if (context.caller.kind !== 'agent') return { data: result }
  const answer = await answerOf(def, result)
  return def.page ? { answer, data: result } : { answer }
}
