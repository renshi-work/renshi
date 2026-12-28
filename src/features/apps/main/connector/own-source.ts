import type { AgentAnswer } from '@renshi/app-sdk/server'
import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { JobAsk } from '../../../../main/jobs/session-jobs'
import { errorMessage } from '../../../../shared/core/errors'
import { previewSource, type AppSource, type AppToolRow, type ForPerson } from '../../shared'
import { untrusted } from '../../../../shared/core/untrusted'
import { withUntrustedRule } from '../check-report'
import { existingAppFile } from '../files/app-files'
import { holderName } from '../keys/holders'
import { appFileRoots } from '../files/page-files'
import { agentCall, type AppCall } from '../server/app-jobs'
import type { ListedTool, ToolListing, ToolOutcome } from '../server/remote'
import { SourceError, type ToolSource } from './tool-source'

/**
 * Tools written in the app (`renshi.mcp.<name>.tools`): their list is kept with the build (`appToolListing`), so a chat
 * that starts never starts the app's program; a call runs in it, the one its pages use, so both share their state. The
 * agent's call is the chat's (`agentCall`): its commands asked as `Chat.approveJob` asks, unless the user allowed the tool.
 */

/** What runs the app's program (`apps.ts`, which sets it: apps.ts reaches the connector, so this never imports it). */
type OwnTools = {
  listing: (source: AppSource) => Promise<Record<string, ToolListing>>
  call: (source: AppSource, server: string, name: string, input: unknown, from: AppCall) => Promise<ToolOutcome>
}
let ownTools: OwnTools = {
  listing: () => Promise.reject(new Error('The apps feature is not loaded.')),
  call: () => Promise.reject(new Error('The apps feature is not loaded.'))
}
export const setOwnTools = (tools: OwnTools) => (ownTools = tools)

/** Where the tool's `asks` reaches the agents, on its MCP listing (`record` keeps it for the Tools tab). */
export const ASKS_META = 'renshi/asks'
/** SDK 1.6: the app's page that shows the tool's call in the chat (`ToolDef.page`), on its listing; Renshi's alone. */
export const PAGE_META = 'renshi/page'

/**
 * A listed tool as MCP gives it to the agents. Who may call it is MCP Apps' `_meta.ui.visibility` (a tool for the pages
 * alone is then never offered to the agent: `forAgent`); its page is Renshi's own key, never a `resourceUri`: the app
 * shows it in its own frame (docs/architecture/mail-next-plan.md, decision 4).
 */
export const mcpTool = (tool: ListedTool): Tool => ({
  name: tool.name,
  ...(tool.title && { title: tool.title }),
  description: tool.description,
  inputSchema: tool.inputSchema as Tool['inputSchema'],
  annotations: { ...(tool.readOnly && { readOnlyHint: true }), ...(tool.title && { title: tool.title }) },
  _meta: {
    [ASKS_META]: tool.asks,
    ...(tool.page && { [PAGE_META]: tool.page }),
    ...(tool.visibility && { ui: { visibility: tool.visibility } })
  }
})

/** The app's page a tool's listing names (`PAGE_META`), if any. */
export function toolPage(tool: Tool): `/${string}` | undefined {
  const page = tool._meta?.[PAGE_META]
  return typeof page === 'string' && page.startsWith('/') ? (page as `/${string}`) : undefined
}

/** What `run` gave, for the page in the chat: JSON of at most this size, else the call shows as its row. */
export const PAGE_DATA_MAX = 1024 * 1024

const ANSWER = z.object({
  text: z.string(),
  images: z.array(z.string()).max(20).optional(),
  files: z.array(z.object({ path: z.string(), name: z.string().max(300).optional() })).max(50).optional(),
  open: z.object({ label: z.string().min(1).max(100), path: z.string().startsWith('/').max(8_000) }).optional()
})

/**
 * What the app's answer gives: the agent's part (pictures as whole paths, each one the app's), and the person's (files
 * the app's, `open` a path of the app). A file that is not the app's is left out, said to the agent in a line.
 */
export function checkedAnswer(raw: unknown, resolve: (path: string) => string): { answer: AgentAnswer; person: ForPerson } {
  const parsed = ANSWER.safeParse(raw)
  if (!parsed.success) throw new Error(`forAgent gave no answer Renshi reads (${parsed.error.issues.map((i) => `${i.path.join('.') || 'answer'}: ${i.message}`).join('; ')}).`)
  const { text, images = [], files = [], open } = parsed.data
  const notes: string[] = []
  const take = (path: string): string | undefined => {
    try {
      return resolve(path)
    } catch (err) {
      notes.push(`(${errorMessage(err)})`)
      return undefined
    }
  }
  const pictures = images.flatMap((path) => take(path) ?? [])
  const shown = files.flatMap((file) => {
    const path = take(file.path)
    return path ? [{ path, ...(file.name?.trim() && { name: file.name.trim() }) }] : []
  })
  return {
    answer: { text: [text, ...notes].join('\n'), ...(pictures.length && { images: pictures }) },
    person: { ...(shown.length && { files: shown }), ...(open && { open }) }
  }
}

const holderSource = (holderId: string): AppSource => previewSource(holderId) ?? { kind: 'installation', installationId: holderId }

/**
 * A file of a chat's row (`AppToolRow.files`, by its place), for the window's `renshi-artifact://app-tool/…`: checked again as
 * the app's own in that session, as the transcript is a file on disk.
 */
export function appToolFile(sessionId: string, row: AppToolRow, index: number): string {
  const file = Number.isInteger(index) ? row.files?.[index] : undefined
  if (!file) throw new Error('No such file.')
  return existingAppFile(appFileRoots({ source: holderSource(row.holder), sessionId }), file.path)
}

/** The tools of one of a holder's own servers. */
export function ownSource(holderId: string, server: string): ToolSource {
  const source = holderSource(holderId)
  return {
    async list() {
      let listing
      try {
        listing = (await ownTools.listing(source))[server]
      } catch (err) {
        throw new SourceError(`It does not build: ${errorMessage(err).split('\n')[0]}`, true)
      }
      return (listing?.tools ?? []).map(mcpTool)
    },
    async call(name, args, { sessionId, chatId, signal, approveJob, person, asked, forPage }) {
      let raw: unknown
      let listed: ListedTool | undefined
      // Someone else's words (an email): fenced, so the agent reads them as data. A tool the listing no longer says (it
      // failed, or changed meanwhile) may be one: fenced too. Its errors as well (a bounce's text): `callConnectorTool`
      // puts the rule before them.
      const fenced = () => !listed || !!listed.untrusted
      const fence = (text: string) => (fenced() ? untrusted(holderName(holderId), text) : text)
      try {
        listed = (await ownTools.listing(source).catch(() => undefined))?.[server]?.tools.find((t) => t.name === name)
        const chat = { id: chatId, sessionId, approveJob: (_tool: string, ask: JobAsk, on: AbortSignal) => approveJob(ask, on) }
        const outcome = await ownTools.call(source, server, name, args, agentCall(chat, name, signal, asked))
        raw = 'answer' in outcome ? outcome.answer : undefined
        if ('answer' in outcome && 'data' in outcome) forPage?.(outcome.data)
      } catch (err) {
        // The tool's own failure (a refused input, what `run` threw), or a program that stopped: the next call starts it again.
        throw new SourceError(fence(errorMessage(err)))
      }
      const roots = appFileRoots({ source, sessionId })
      const { answer, person: extras } = checkedAnswer(raw, (path) => existingAppFile(roots, path))
      if (extras.files || extras.open) person?.(extras)
      return fenced() ? { ...answer, text: withUntrustedRule([fence(answer.text)]).join('\n') } : answer
    },
    close: () => {}
  }
}
