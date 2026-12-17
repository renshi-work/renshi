import { isUnknownPart, NEEDS_NEWER } from '../../../../shared/core/newer'
import type { TranscriptItem } from '../../../../shared/core/transcript'
import type { ChatBranch } from '../../../../shared/core/sessions'
import { attachableTitle } from '../../../../shared/attachables'
import { toolSummary } from '@/chat/transcript/tool-labels'
import { languageFor } from '@/lib/workspace'
import { SUBAGENT_TOOLS, toolKind } from '../../../../features/agents/shared'

/** The row of a session's first message that makes its separate copy (main's sessions/drafts.ts): a new branch, or an existing one picked up. */
export const isCopyRow = (name: string) => name === 'New branch' || name === 'Existing branch'

export { ASK_TOOLS, toolKind, type ToolKind } from '../../../../features/agents/shared'

export type ToolItem = Extract<TranscriptItem, { kind: 'tool' }>
export type NoticeItem = Extract<TranscriptItem, { kind: 'notice' }>
export type AssistantItem = Extract<TranscriptItem, { kind: 'assistant' }>
export type UserItem = Extract<TranscriptItem, { kind: 'user' }>
export type TurnEnd = Extract<TranscriptItem, { kind: 'turn-end' }>

/** What a shell call is for, in the agent's words ("List sibling repos"), when it said (Claude Code's Bash and Copilot's shell carry a `description`; Codex never does). */
export function toolIntent(name: string, input: unknown): string | undefined {
  if (toolKind(name) !== 'shell' || !input || typeof input !== 'object') return undefined
  const description = (input as Record<string, unknown>).description
  return typeof description === 'string' && description.trim() ? description.replace(/\s+/g, ' ').trim() : undefined
}

/** A call that started a subagent: its row shows the subagent's own calls. */
export const isSubagentCall = (tool: ToolItem, children?: ToolItem[]) => SUBAGENT_TOOLS.has(tool.name) || !!children?.length

/** A string field of a call's input. */
const inputField = (input: unknown, key: string) => {
  const value = input && typeof input === 'object' ? (input as Record<string, unknown>)[key] : undefined
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/** A subagent's type ("Explore", "general-purpose") and task, from the call that started it. */
export function subagentLabel(tool: ToolItem): { type: string; task: string } {
  return {
    type: inputField(tool.input, 'subagent_type') ?? inputField(tool.input, 'agent_type') ?? 'Agent',
    task: inputField(tool.input, 'description') ?? inputField(tool.input, 'name') ?? ''
  }
}

/**
 * The subagents at work in the foreground (calls of the turn that started one and have not returned), oldest first.
 * One sent to the background is no longer here: it is the agent's background work.
 */
export function runningSubagents(items: TranscriptItem[]): ToolItem[] {
  const parents = new Set(items.flatMap((i) => (i.kind === 'tool' && i.parent ? [i.parent] : [])))
  return items.filter(
    (i): i is ToolItem => i.kind === 'tool' && !i.parent && i.status === 'running' && !i.background && (SUBAGENT_TOOLS.has(i.name) || parents.has(i.id))
  )
}

/**
 * `runningSubagents` for a store selector, which must return the same object while nothing changed: the last list
 * again while it holds the same items (the reducer keeps an item's object until that item changes), and nothing
 * recomputed for the same transcript.
 */
export function runningSubagentsKeeper(): (items: TranscriptItem[]) => ToolItem[] {
  let seen: TranscriptItem[] | undefined
  let last: ToolItem[] = []
  return (items) => {
    if (items === seen) return last
    seen = items
    const next = runningSubagents(items)
    if (next.length !== last.length || next.some((item, i) => item !== last[i])) last = next
    return last
  }
}

/**
 * What a subagent answered, without the frame its CLI puts around it for the main agent (Claude Code: a hand-back
 * preamble, then the report indented by two spaces, then `agentId: …` and a `<usage>` block at column zero).
 */
export function subagentReport(output: string): string {
  const marker = 'The report follows:\n'
  const at = output.indexOf(marker)
  if (at !== -1) {
    const lines: string[] = []
    for (const line of output.slice(at + marker.length).split('\n')) {
      if (line && !line.startsWith('  ')) break
      lines.push(line.slice(2))
    }
    return lines.join('\n').trim()
  }
  return output
    .replace(/<tools-used-before-summary>[\s\S]*?<\/tools-used-before-summary>/g, '')
    .replace(/<usage>[\s\S]*?<\/usage>/g, '')
    .replace(/^agentId: .*$/m, '')
    .trim()
}

/** One row of a turn's timeline: a tool call, a note between calls, an info notice, or back-to-back browser calls. */
export type TimelineEntry =
  | { kind: 'tool'; id: string; tool: ToolItem; children?: ToolItem[] }
  | { kind: 'note'; id: string; item: AssistantItem }
  | { kind: 'notice'; id: string; item: NoticeItem }
  | { kind: 'browser-group'; id: string; tools: ToolItem[] }

/** What opens a turn: the user's message, or the notice of the variables they entered for the agent to carry on. */
const opensTurn = (item: TranscriptItem) => item.kind === 'user' || (item.kind === 'notice' && !!item.resumed)

/**
 * A user message and what the agent did about it, up to the next one. Outside the fold: `lead` (what the agent said
 * before its first call), `errors` and, once finished, `answer` (the assistant items after the last call); `body` is
 * the rest in order. Live, a message after the latest call stays in `body` (another call may follow, so it is not the
 * answer yet); only a turn that has made no call yet streams its `answer` outside, and that text becomes the `lead`
 * once a call comes, in the same place. So the thread never moves a message into the fold.
 */
export interface Turn {
  id: string
  user?: UserItem
  /** In the user message's place: the variables they entered, without a message (`resumed`). Never in the fold. */
  opening?: NoticeItem
  /** What the message also told the agent ("Updated for the agent: …"), under it. In sight, never in the fold nor counted. */
  told?: NoticeItem
  /**
   * What Renshi did for a session's first message before the agent had it: its new branch, then the setup script. In
   * sight like the message, never in the fold nor counted as the agent's calls.
   */
  preparation: ToolItem[]
  /** The notice of its setup script's failure, drawn under that row; one of `errors` too. */
  preparationError?: NoticeItem
  lead: AssistantItem[]
  body: TimelineEntry[]
  answer: AssistantItem[]
  errors: NoticeItem[]
  end?: TurnEnd
  live: boolean
  /** How many items `body` holds (each browser step counts), not counting a live turn's notes after its latest call. */
  size: number
  /** The notes `size` counts. */
  notes: number
  /** When it started: what opened it, else its first item. */
  start: number
  /** When it ended: its `turn-end`, else its last item. */
  finish: number
  /** The items it was built from (to reuse it while they are unchanged). */
  items: TranscriptItem[]
}

/**
 * The last finished answer of a chat (not stopped, not failed): its words, and the item a "New chat from here" keeps
 * up to (the turn's end). Undefined before there is one.
 */
export function lastAnswer(items: TranscriptItem[], running: boolean): { text: string; upTo: string } | undefined {
  const turn = groupTurns(items, running).findLast((t) => !t.live && !t.end?.stopped && !t.errors.length && t.answer.some((a) => a.text.trim()))
  const upTo = turn && (turn.end ?? turn.items.at(-1))
  if (!turn || !upTo) return undefined
  return { text: turn.answer.map((a) => a.text.trim()).filter(Boolean).join('\n\n'), upTo: upTo.id }
}

/** Turns by their first item, reused while their items are the same objects, so unchanged turns keep their identity. */
const builtTurns = new WeakMap<TranscriptItem, Turn>()

/**
 * The transcript as turns. Items before the first one that opens a turn, and those after a turn's end (the agent speaking by
 * itself), form a turn without `user`.
 */
export function groupTurns(items: TranscriptItem[], running: boolean): Turn[] {
  const chunks: TranscriptItem[][] = []
  /** The chunk of each call, so a subagent's call goes to its subagent's turn, even after that turn ended. */
  const chunkOf = new Map<string, TranscriptItem[]>()
  /** Whether the last chunk holds a `turn-end` (kept as a flag: scanning the chunk per item was quadratic). */
  let ended = false
  for (const item of items) {
    if (item.kind === 'tool') {
      const parent = item.parent && chunkOf.get(item.parent)
      if (parent) {
        parent.push(item)
        chunkOf.set(item.id, parent)
        continue
      }
    }
    const last = chunks.at(-1)
    // After a turn's end, anything but another `turn-end` is a turn the agent started by itself (background work
    // ended): a turn of its own, without a user message.
    if (!last || opensTurn(item) || (item.kind !== 'turn-end' && ended)) {
      chunks.push([item])
      ended = false
    } else last.push(item)
    if (item.kind === 'turn-end') ended = true
    if (item.kind === 'tool') chunkOf.set(item.id, chunks.at(-1)!)
  }
  return chunks.map((chunk, index) => {
    const live = running && index === chunks.length - 1
    const built = builtTurns.get(chunk[0])
    if (built && built.live === live && built.items.length === chunk.length && built.items.every((item, i) => item === chunk[i])) return built
    const turn = buildTurn(chunk, live)
    builtTurns.set(chunk[0], turn)
    return turn
  })
}

function buildTurn(chunk: TranscriptItem[], live: boolean): Turn {
  const user = chunk[0].kind === 'user' ? chunk[0] : undefined
  const opening = chunk[0].kind === 'notice' && chunk[0].resumed ? chunk[0] : undefined
  // The first one: a later one only comes from the agent's process ending after the turn did.
  const end = chunk.find((i) => i.kind === 'turn-end')
  // A subagent's calls go under the row of the call that started it, not in the turn's timeline.
  const children = new Map<string, ToolItem[]>()
  for (const item of chunk) if (item.kind === 'tool' && item.parent) children.set(item.parent, [...(children.get(item.parent) ?? []), item])
  const told = chunk.find((i): i is NoticeItem => i.kind === 'notice' && !!i.told)
  const rows = chunk.filter((i) => !opensTurn(i) && i !== told && i.kind !== 'turn-end' && !(i.kind === 'tool' && i.parent))
  const preparation: ToolItem[] = []
  // Main's sessions/drafts.ts writes them right after the message; a setup script without a branch is an ordinary row.
  for (const item of rows) {
    if (item.kind !== 'tool' || !(preparation.length ? item.name === 'Setup script' && preparation.length === 1 : isCopyRow(item.name))) break
    preparation.push(item)
  }
  const content = rows.slice(preparation.length)
  const firstTool = content.findIndex((i) => i.kind === 'tool')
  const lastTool = content.findLastIndex((i) => i.kind === 'tool')

  const lead: AssistantItem[] = []
  const body: TimelineEntry[] = []
  const answer: AssistantItem[] = []
  const errors: NoticeItem[] = []
  let size = 0
  let notes = 0
  content.forEach((item, i) => {
    switch (item.kind) {
      case 'assistant':
        if (i < firstTool) lead.push(item)
        else if (i > lastTool && (!live || lastTool < 0)) answer.push(item)
        else if (item.text.trim()) {
          body.push({ kind: 'note', id: item.id, item })
          // A live turn's note after its latest call may turn out to be the answer: it does not decide the fold.
          if (i < lastTool) {
            size++
            notes++
          }
        }
        return
      case 'notice':
        // Errors stay in sight, live or finished.
        if (item.level === 'error') errors.push(item)
        else {
          body.push({ kind: 'notice', id: item.id, item })
          size++
        }
        return
      case 'tool': {
        size++
        const prev = body.at(-1)
        if (toolKind(item.name) === 'browser') {
          if (prev?.kind === 'browser-group') {
            prev.tools.push(item)
            return
          }
          if (prev?.kind === 'tool' && toolKind(prev.tool.name) === 'browser') {
            body[body.length - 1] = { kind: 'browser-group', id: prev.id, tools: [prev.tool, item] }
            return
          }
        }
        body.push({ kind: 'tool', id: item.id, tool: item, children: children.get(item.id) })
        return
      }
      // A kind only a newer Renshi has: its place, quietly.
      default: {
        const { id, ts } = item as TranscriptItem
        body.push({ kind: 'notice', id, item: { id, kind: 'notice', level: 'info', text: NEEDS_NEWER, ts } })
        size++
      }
    }
  })

  // The agent only starts after the script, so the first error is the script's.
  const preparationError = preparation.at(-1)?.name === 'Setup script' && preparation.at(-1)?.status === 'error' ? errors[0] : undefined
  const start = user?.ts ?? chunk[0].ts
  const finish = end?.ts ?? chunk[chunk.length - 1].ts
  return { id: chunk[0].id, user, opening, told, preparation, preparationError, lead, body, answer, errors, end, live, size, notes, start, finish, items: chunk }
}

/**
 * A turn folds into one line when it holds at least two items, or a note. The same rule live and finished (a live
 * turn's notes after its latest call left out, as they may become the answer), so the block keeps its shape when the
 * turn ends.
 */
export function turnFolds(turn: Turn): boolean {
  // A call whose server shipped a page: its frame is outside the fold, its row inside.
  return turn.size >= 2 || turn.notes > 0 || timelineTools(turn.body).some((tool) => tool.page)
}

/**
 * What a folded live turn shows under its line: the agent's latest note (before or after it) and the call it is on
 * now (a browser group as one row), then any notice after that call, in the order they came. The calls between them
 * stay in the fold.
 */
export function liveTail(body: TimelineEntry[]): TimelineEntry[] {
  const found = body.findLastIndex((e) => e.kind === 'tool' || e.kind === 'browser-group')
  const call = found >= 0 ? found : body.length - 1
  const note = body.findLastIndex((e) => e.kind === 'note')
  return body.filter((e, i) => i === call || i === note || (i > call && e.kind === 'notice'))
}

/** The tools of a timeline, browser groups unpacked. */
export function timelineTools(body: TimelineEntry[]): ToolItem[] {
  return body.flatMap((e) => (e.kind === 'tool' ? [e.tool] : e.kind === 'browser-group' ? e.tools : []))
}

/** Calls that failed. The calls cut off by Stop (main marks them `stopped`) are not failures. */
export function failedTools(turn: Turn): ToolItem[] {
  return timelineTools(turn.body).filter((t) => t.status === 'error' && !t.stopped)
}

export interface TurnSummary {
  verb: 'Worked for' | 'Stopped after'
  duration: string
  /** Tool calls of every kind ("15 tool calls"; 0 when it only answered). */
  calls: number
  failed: number
}

/** A finished turn in one line: "Worked for 50s · 15 tool calls (2 failed)" (a live one shows the counts only). */
export function turnSummary(turn: Turn): TurnSummary {
  return {
    verb: turn.end?.stopped ? 'Stopped after' : 'Worked for',
    duration: formatDuration(turn.finish - turn.start),
    calls: timelineTools(turn.body).length,
    failed: failedTools(turn).length
  }
}

/** 40s, 2m 13s, 1h 05m. */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

/** Whether `path` is `root` or inside it; the rest after the separator. */
function under(path: string, root: string): string | undefined {
  if (!root) return undefined
  const base = root.replace(/[\\/]+$/, '')
  if (path === base) return ''
  if (path.startsWith(base) && (path[base.length] === '/' || path[base.length] === '\\')) return path.slice(base.length + 1)
  return undefined
}

/** A file as its row names it: its name and its folder (`components/index.ts`), from the session's folder when inside. */
export function fileLabel(path: string, cwd: string): string {
  const parts = (under(path, cwd) ?? path).split(/[\\/]+/).filter(Boolean)
  return parts.slice(-2).join('/') || path
}

/** A path relative to the session's folder, else under `~/`, else as it is. */
export function shortPath(path: string, cwd: string, home: string): string {
  const inCwd = under(path, cwd)
  if (inCwd !== undefined) return inCwd || '.'
  const inHome = under(path, home)
  if (inHome !== undefined) return inHome ? `~/${inHome}` : '~'
  return path
}

/** A string field of a call's input. */
function field(input: unknown, ...keys: string[]): string | undefined {
  if (!input || typeof input !== 'object') return undefined
  for (const key of keys) {
    const value = (input as Record<string, unknown>)[key]
    if (typeof value === 'string' && value) return value
  }
  return undefined
}

/**
 * What a call's row (and the agent bar) names after the tool's label. Files by name and folder (the full path is in the expanded input): a read
 * or edit's file, every file of Codex's "Edit files"; a search's pattern, then the folder it looked in.
 */
export function toolTarget(tool: ToolItem, cwd: string, home: string): string {
  const kind = toolKind(tool.name)
  if (kind === 'read' || kind === 'edit') {
    const file = field(tool.input, 'file_path', 'notebook_path', 'path')
    if (file) return fileLabel(file, cwd)
    const changes = (tool.input as { changes?: Array<{ path?: unknown }> } | null)?.changes
    const files = Array.isArray(changes) ? changes.flatMap((c) => (typeof c?.path === 'string' ? [fileLabel(c.path, cwd)] : [])) : []
    if (files.length) return files.join(', ')
  }
  if (kind === 'search') {
    const pattern = field(tool.input, 'pattern')
    const folder = field(tool.input, 'path')
    if (pattern) return folder && folder.replace(/[\\/]+$/, '') !== cwd.replace(/[\\/]+$/, '') ? `${pattern} in ${fileLabel(folder, cwd)}` : pattern
  }
  const summary = toolSummary(tool.name, tool.input)
  return summary && shortPath(summary, cwd, home)
}

/**
 * What right-click copies from a call's row, by kind: a shell call's command, a file call's path, a browser or web
 * call's URL, else its input; then its output when it has one. A subagent's row copies its report instead.
 */
export function toolCopies(tool: ToolItem, children?: ToolItem[]): Array<{ label: string; text: string }> {
  if (isSubagentCall(tool, children)) return tool.output ? [{ label: 'Copy report', text: subagentReport(tool.output) }] : []
  const kind = toolKind(tool.name)
  const command = kind === 'shell' ? field(tool.input, 'command') : undefined
  const path = kind === 'read' || kind === 'edit' ? field(tool.input, 'file_path', 'notebook_path', 'path') : undefined
  const url = field(tool.input, 'url')
  const first = command
    ? { label: 'Copy command', text: command }
    : path
      ? { label: 'Copy path', text: path }
      : url
        ? { label: 'Copy URL', text: url }
        : tool.input !== undefined && tool.input !== null
          ? { label: 'Copy input', text: typeof tool.input === 'string' ? tool.input : JSON.stringify(tool.input, null, 2) }
          : undefined
  return [...(first ? [first] : []), ...(tool.output ? [{ label: 'Copy output', text: tool.output }] : [])]
}

// ---- A call's input and output, for reading ------------------------------------------------

/** One argument of a call: a single line beside its name, or a block under it (multi-line text, nested values). */
export type PayloadField =
  | { key: string; kind: 'inline'; text: string; json: boolean }
  | { key: string; kind: 'block'; text: string; language: string }

/** A call's input or output as shown: its fields when it is an object, else text (JSON pretty-printed). */
export type ToolPayload = { kind: 'fields'; fields: PayloadField[] } | { kind: 'code'; text: string; language: string }

/** Keys whose text is the file named by the call's path, so it gets that file's highlighting. */
const FILE_TEXT_KEYS = new Set(['content', 'new_string', 'old_string', 'new_source', 'text'])

/** A JSON object or array in a string, if it is one (a cut-off output is not). */
function parseJson(text: string): object | undefined {
  const trimmed = text.trim()
  if (!/^[[{]/.test(trimmed)) return undefined
  try {
    const value: unknown = JSON.parse(trimmed)
    return value && typeof value === 'object' ? value : undefined
  } catch {
    return undefined
  }
}

const pretty = (value: unknown) => JSON.stringify(value, null, 2)

function payloadField(key: string, value: unknown, fileLanguage: string): PayloadField {
  if (typeof value === 'string') {
    const json = parseJson(value)
    if (json) return { key, kind: 'block', text: pretty(json), language: 'json' }
    if (!value.includes('\n')) return { key, kind: 'inline', text: value, json: false }
    const language = key === 'command' ? 'bash' : FILE_TEXT_KEYS.has(key) ? fileLanguage : 'text'
    return { key, kind: 'block', text: value, language }
  }
  if (value && typeof value === 'object') {
    const empty = Array.isArray(value) ? value.length === 0 : Object.keys(value).length === 0
    if (!empty) return { key, kind: 'block', text: pretty(value), language: 'json' }
  }
  return { key, kind: 'inline', text: value === undefined ? 'undefined' : JSON.stringify(value), json: true }
}

/**
 * How to show a call's input or output. An object (or a string holding one, as many tools return) becomes its fields,
 * with string values as written (real line breaks, no escapes) and text of the call's file highlighted as that file;
 * arrays are pretty-printed JSON; anything else is the text itself.
 */
export function toolPayload(value: unknown): ToolPayload {
  const parsed = typeof value === 'string' ? (parseJson(value) ?? value) : value
  if (typeof parsed === 'string') return { kind: 'code', text: parsed, language: 'text' }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).length) {
    const path = field(parsed, 'file_path', 'notebook_path', 'path', 'filePath')
    const fileLanguage = path ? languageFor(path) : 'text'
    return { kind: 'fields', fields: Object.entries(parsed).map(([key, v]) => payloadField(key, v, fileLanguage)) }
  }
  return { kind: 'code', text: parsed === undefined ? '' : pretty(parsed), language: 'json' }
}

/** A user message as words, its attachments as their titles where they were ("check [login.png] again"): what Copy writes. */
export function userMessageText(item: UserItem): string {
  const title = (id: string) => {
    const a = item.artifacts?.find((x) => x.id === id)
    return a ? `[${attachableTitle(a)}]` : ''
  }
  if (!item.parts) return [item.text, ...(item.artifacts ?? []).map((a) => `[${attachableTitle(a)}]`)].filter(Boolean).join(' ')
  const inline = new Set(item.parts.flatMap((p) => ('artifactId' in p ? [p.artifactId] : [])))
  const after = (item.artifacts ?? []).filter((a) => !inline.has(a.id)).map((a) => ` [${attachableTitle(a)}]`)
  return [...item.parts.map((p) => ('text' in p ? p.text : isUnknownPart(p) ? `[${NEEDS_NEWER}]` : title(p.artifactId))), ...after].join('').trim()
}

/** The ids of a branch's items copied from the chat it was made from (its first `branch.items`): dimmed in the thread and the turn rail. */
export function copiedIds(items: TranscriptItem[], branch: ChatBranch | undefined): Set<string> {
  return new Set(branch ? items.slice(0, branch.items).map((i) => i.id) : [])
}
