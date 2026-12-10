import type { SessionConfigOption, SessionConfigSelectOption, StopReason, ToolCall, ToolCallContent, ToolCallUpdate, ToolKind } from '@agentclientprotocol/sdk'
import { resolve } from 'node:path'
import { containedPath } from '../../../main/platform'
import type { PermissionMode } from '../../../shared/core/agents'
import { isAppServer } from '../../../shared/core/app-servers'
import { writesAgentConfig, writesInside } from './agent-config'
import { contentToText, truncate } from './runner'

/** ACP's tool kinds → Renshi's row names, for agents that fill `kind` (DeepSeek sends `other` and its tools' names). */
const KIND_NAMES: Partial<Record<ToolKind, string>> = {
  read: 'Read',
  edit: 'Edit',
  delete: 'Edit',
  move: 'Edit',
  execute: 'Shell',
  search: 'Grep',
  fetch: 'WebFetch'
}

type Args = Record<string, unknown>
const asArgs = (value: unknown): Args => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Args) : {})

/** A tool call's row: Renshi's name for it, the input its row and the permission prompt read, whether it runs on in the background. */
export interface AcpToolRow {
  name: string
  input: unknown
  background?: true
}

/**
 * The row of a `tool_call`: the agent's tool name through its table (DeepSeek's `bash` → `Shell`), else ACP's `kind`,
 * else the name as is; the app's own MCP tools by their bare name (`mcp__qa__record_check` → `record_check`), as the
 * other agents' rows show them. A path the input names under another key, or in `locations`, becomes `file_path`.
 */
export function toolRow(call: Pick<ToolCall, 'title' | 'name' | 'kind' | 'rawInput' | 'locations'>, toolNames: Record<string, string>): AcpToolRow {
  const raw = call.name || call.title
  const mcp = /^mcp__(.+?)__(.+)$/.exec(raw)
  const name = toolNames[raw] ?? (mcp ? (isAppServer(mcp[1]) ? mcp[2] : raw) : ((call.kind && KIND_NAMES[call.kind]) ?? raw))
  if (mcp) return { name, input: call.rawInput }
  const args = asArgs(call.rawInput)
  const path = args.file_path ?? args.path ?? args.filePath ?? call.locations?.[0]?.path
  const input = path !== undefined && args.file_path === undefined ? { ...args, file_path: path } : (call.rawInput ?? {})
  return { name, input, ...(args.run_in_background === true && { background: true as const }) }
}

/** A finished call's output: its text content, else its raw output. */
export function toolOutput(update: Pick<ToolCallUpdate, 'content' | 'rawOutput'>): string | undefined {
  const blocks = (update.content ?? []).flatMap((c) => (c.type === 'content' ? [c.content] : []))
  if (blocks.length) return truncate(contentToText(blocks))
  if (update.rawOutput !== undefined && update.rawOutput !== null) {
    return truncate(typeof update.rawOutput === 'string' ? update.rawOutput : JSON.stringify(update.rawOutput, null, 2))
  }
  return undefined
}

/** The first diff of a call's content as Edit's input (`file_path`, `old_string`, `new_string`), when the input had none. */
export function diffInput(input: unknown, content: ToolCallContent[] | null | undefined): unknown {
  const diff = content?.find((c): c is Extract<ToolCallContent, { type: 'diff' }> => c.type === 'diff')
  const args = asArgs(input)
  if (!diff || args.old_string !== undefined || args.new_string !== undefined) return undefined
  return { ...args, file_path: args.file_path ?? diff.path, old_string: diff.oldText ?? '', new_string: diff.newText }
}

const READS = new Set(['Read', 'Grep', 'Glob'])
const EDITS = new Set(['Edit', 'Write'])

export interface Decision {
  /** The chat's permission mode, as the agent runs it (`agentPermission`). */
  mode: PermissionMode
  /** One of the app's servers or connectors this process was given: they ask the user themselves. */
  ownTool: boolean
  /** Folders reads go to without asking: the session's and the app repository (any profile). */
  readRoots: string[]
  /** Folders writes may go to without asking in Auto-accept edits: the session's and, with a profile, the app repository. */
  roots: string[]
  cwd: string
  /** A turn is running: someone can answer. */
  turnRunning: boolean
  /** "Allow for this chat" was given for this call's key. */
  remembered: boolean
  /** The `renshi` plugin's folder: never written unasked. */
  plugin?: string
}

/** Whether `path` (relative to `cwd`) really lies inside one of `roots`: `..` and links resolved on both sides. */
const insideAny = (path: string, roots: string[], cwd: string) =>
  roots.some((root) => containedPath(root, resolve(cwd, path), { real: true, allowRoot: true }) !== undefined)

/** Whether an edit goes into an agent's config in the session's folder or the app repository, or into the `renshi` plugin. */
export function writesConfig(row: AcpToolRow, d: Pick<Decision, 'readRoots' | 'cwd' | 'plugin'>): boolean {
  const path = asArgs(row.input).file_path
  if (!EDITS.has(row.name) || typeof path !== 'string') return false
  return writesAgentConfig([path], d.readRoots, d.cwd) || writesInside([path], d.plugin, d.cwd)
}

/**
 * What to do with a permission request (Copilot's rules): the app's own tools and Full access go ahead; a read inside
 * the session's folder or the app repository (a search with no path reads the folder) and, in Auto-accept edits, an
 * edit inside the session's folder or, with a profile, the app repository go ahead; with no turn running nobody can
 * answer; an action the user allowed for this chat goes ahead; anything else is asked. An edit into an agent's config
 * or the `renshi` plugin (`writesConfig`) is asked each time.
 */
export function decide(row: AcpToolRow, d: Decision): 'allow' | 'reject' | 'ask' {
  if (d.ownTool || d.mode === 'bypass') return 'allow'
  const path = asArgs(row.input).file_path
  if (READS.has(row.name) && insideAny(typeof path === 'string' ? path : d.cwd, d.readRoots, d.cwd)) return 'allow'
  const config = writesConfig(row, d)
  if (d.mode === 'acceptEdits' && EDITS.has(row.name) && typeof path === 'string' && !config && insideAny(path, d.roots, d.cwd)) return 'allow'
  if (!d.turnRunning) return 'reject'
  return d.remembered && !config ? 'allow' : 'ask'
}

/** The permission prompt for a call: the names it reads (Bash, Edit, WebFetch, mcp__server__tool), what "Allow for this chat" keeps. */
export function permissionPrompt(row: AcpToolRow, raw: string): { name: string; input: unknown; remember: string } {
  const args = asArgs(row.input)
  // The agent's reason for asking (DeepSeek: why the call needs to leave its sandbox).
  const description = args.description ?? args.justification
  const input = description !== undefined && args.description === undefined ? { ...args, description } : row.input
  switch (row.name) {
    case 'Shell':
      return { name: 'Bash', input, remember: `Bash:${String(args.command ?? '')}` }
    case 'Edit':
    case 'Write':
      return { name: row.name, input, remember: `Edit:${String(args.file_path ?? raw)}` }
    case 'WebFetch': {
      let host = String(args.url ?? '')
      try {
        host = new URL(host).hostname
      } catch {
        /* the whole address, then */
      }
      return { name: 'WebFetch', input, remember: `WebFetch:${host}` }
    }
    default:
      // An MCP tool keeps its full name in the prompt, as the other agents' prompts read.
      return { name: /^mcp__/.test(raw) ? raw : row.name, input, remember: `tool:${raw}` }
  }
}

/** A select option's choices, groups flattened. */
export function selectChoices(option: SessionConfigOption): SessionConfigSelectOption[] {
  if (option.type !== 'select') return []
  return option.options.flatMap((o) => ('group' in o ? o.options : [o]))
}

/** The option of a category (`model`, `thought_level`). */
export function optionOf(options: SessionConfigOption[], category: string): SessionConfigOption | undefined {
  return options.find((o) => o.category === category && o.type === 'select')
}

/**
 * The value of the model option to select for `model`: `found` when the agent offers it (`value`: undefined when it is
 * already the current one), else the ids it does offer. An option that is only the current value echoed back (named
 * exactly as its id, while the agent lists others: DeepSeek adds the model it started on even when the account lacks
 * it) does not count as offered.
 */
export function matchModel(
  option: SessionConfigOption,
  model: string,
  modelId: (value: string) => string | undefined
): { found: true; value?: string } | { found: false; offered: string[] } {
  if (option.type !== 'select') return { found: false, offered: [] }
  const choices = selectChoices(option)
  const echoed = (c: SessionConfigSelectOption) => c.value === option.currentValue && c.name === modelId(c.value) && choices.length > 1
  const offered = choices.filter((c) => modelId(c.value) !== undefined && !echoed(c))
  const match = offered.find((c) => modelId(c.value) === model)
  if (!match) {
    // The only one listed (the account's list did not load): taken on trust.
    if (choices.length === 1 && modelId(choices[0].value) === model) return { found: true }
    return { found: false, offered: [...new Set(offered.map((c) => modelId(c.value)!))] }
  }
  return { found: true, value: match.value === option.currentValue ? undefined : match.value }
}

/** Effort levels from lowest to highest, every agent's, to step down to one a model takes. */
const EFFORT_ORDER = ['off', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

/**
 * The value of the effort option for `effort`: the same level when offered, else the closest one below, else the
 * lowest; `stepped` names the one used when it differs. Undefined when there is nothing to change.
 */
export function matchEffort(option: SessionConfigOption, effort: string): { value?: string; stepped?: string; offered: string[] } {
  if (option.type !== 'select') return { offered: [] }
  const values = selectChoices(option).map((c) => c.value).filter(Boolean)
  const pick = values.includes(effort)
    ? effort
    : (EFFORT_ORDER.slice(0, Math.max(0, EFFORT_ORDER.indexOf(effort))).reverse().find((level) => values.includes(level)) ??
      EFFORT_ORDER.find((level) => values.includes(level)) ??
      values[0])
  if (!pick) return { offered: values }
  return { value: pick === option.currentValue ? undefined : pick, stepped: pick === effort ? undefined : pick, offered: values }
}

/** Why a turn ended early, in a sentence (undefined: it ended normally or was stopped). */
export function stopReasonText(reason: StopReason, agent: string): string | undefined {
  switch (reason) {
    case 'end_turn':
    case 'cancelled':
      return undefined
    case 'max_tokens':
      return `${agent} stopped: its answer reached the length limit.`
    case 'max_turn_requests':
      return `${agent} stopped: it reached its limit of steps for one message.`
    case 'refusal':
      return `${agent} declined to continue.`
  }
}
