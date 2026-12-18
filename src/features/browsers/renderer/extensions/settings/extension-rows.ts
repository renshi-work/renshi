import type { ExtensionProgress, ExtensionView, IdentityExtension } from '../../../shared'
import { addingLine, gapsLine, lowerFirst, nameList } from '../../../shared/extension-copy'

/**
 * What a row of an identity's extensions shows (Settings → Browser → the identity, 4a–4k), worked out in Node: its
 * line, its switches, what its trailing button does. The components only draw it.
 */

/** One part of a row's second line, joined with " · "; `path`: a folder, cut in its middle. */
export type LinePart = { text: string; path?: true }

export interface ExtensionRowModel {
  id: string
  name: string
  icon?: string
  pinned: boolean
  /** Its second line ("8.11.4"; "Unpacked · ~/code/x"; "4.9.110 · Off"; "4.9.112 is ready and asks for more: …"). */
  line: LinePart[]
  /** What is wrong with it (its folder is gone, it failed to load), in the line's place of honour. */
  error?: string
  /** "1 feature doesn’t work in Renshi", opening the gaps in place (4e). */
  gaps?: string
  /** Its button before the switches: Review a waiting update (4k), Reload an unpacked folder. */
  action?: 'review' | 'reload'
  /** The "On" switch. */
  on: boolean
  /** The "Agents can use it" switch: shown on only while the extension is on; it can't be changed while off. */
  agents: boolean
  agentsDisabled: boolean
  /** It has an options page (⋯ → Options). */
  options: boolean
  /** A store extension: ⋯ → Check for an update. */
  store: boolean
}

/** `~/code/react/…` for a folder in the home folder. */
export function shortPath(path: string, home: string): string {
  if (home && (path === home || path.startsWith(`${home}/`) || path.startsWith(`${home}\\`))) return `~${path.slice(home.length)}`
  return path
}

/**
 * An extension as main lists it, with the user's switches as settings hold them now: a switch flipped shows at once,
 * before main lists the identity's extensions again.
 */
export function withRecord(view: ExtensionView, record: IdentityExtension | undefined): ExtensionView {
  if (!record) return view
  const flags = { off: record.off, pinned: record.pinned, agents: record.agents, pendingUpdate: record.pendingUpdate }
  const status = record.pendingUpdate ? 'update-waits' : view.status === 'on' || view.status === 'off' || view.status === 'update-waits' ? (record.off ? 'off' : 'on') : view.status
  return { ...view, ...flags, status }
}

/** An extension settings keep but main has not listed yet (its files unread): what settings say of it. */
export function recordView({ granted: _granted, ...record }: IdentityExtension): ExtensionView {
  return { ...record, status: record.pendingUpdate ? 'update-waits' : record.off ? 'off' : 'on', can: [], gaps: [], popup: false, options: false }
}

export function extensionRow(view: ExtensionView, home: string): ExtensionRowModel {
  const on = !view.off && view.status !== 'off' && view.status !== 'update-waits'
  const unpacked = view.source.kind === 'unpacked' ? view.source.path : undefined
  const line: LinePart[] = []
  let action: ExtensionRowModel['action'] = unpacked ? 'reload' : undefined
  let error: string | undefined
  if (view.status === 'update-waits' && view.pendingUpdate) {
    const asks = view.pendingUpdate.asks.map(lowerFirst)
    line.push({ text: `${view.pendingUpdate.version} is ready and asks for more${asks.length ? `: ${nameList(asks)}` : ''}` })
    action = 'review'
  } else {
    if (unpacked) line.push({ text: 'Unpacked' }, { text: shortPath(unpacked, home), path: true })
    else line.push({ text: view.version })
    if (!on) line.push({ text: 'Off' })
  }
  if (view.status === 'missing') error = view.error ?? 'Its folder is gone.'
  else if (view.status === 'failed') error = view.error ?? 'It could not be loaded.'
  return {
    id: view.id,
    name: view.name,
    icon: view.icon,
    pinned: !!view.pinned,
    line,
    error,
    gaps: view.gaps.length ? gapsLine(view.gaps.length) : undefined,
    action,
    on,
    agents: on && !!view.agents,
    agentsDisabled: !on,
    options: view.options,
    store: view.source.kind === 'store'
  }
}

/** An extension being added, as its row shows it (4d) until main lists it. */
export function addingRow(progress: Extract<ExtensionProgress, { phase: 'adding' }>): { token: string; id: string; name: string; line: string } {
  return { token: progress.token, id: progress.id, name: progress.name, line: addingLine(progress.received, progress.total) }
}

/**
 * The additions in progress on an identity, by token, after one `progress` event: `adding` holds its row, the others
 * end it. `failed` comes back as the error to show under the list.
 */
export function followProgress(
  adding: ReadonlyMap<string, Extract<ExtensionProgress, { phase: 'adding' }>>,
  progress: ExtensionProgress
): { adding: Map<string, Extract<ExtensionProgress, { phase: 'adding' }>>; error?: string } {
  const next = new Map(adding)
  if (progress.phase === 'adding') next.set(progress.token, progress)
  else next.delete(progress.token)
  return { adding: next, error: progress.phase === 'failed' ? `Could not add ${progress.name}. ${progress.message}` : undefined }
}

/**
 * What flipping one of a row's switches does: "On" of an extension whose update waits opens its review (4k: main
 * refuses turning it on before); "Agents can use it" turned on asks first (4f, 4g); anything else is set at once.
 */
export function switchIntent(
  view: Pick<ExtensionView, 'pendingUpdate'>,
  which: 'on' | 'agents',
  on: boolean
): { kind: 'review' } | { kind: 'ask' } | { kind: 'set'; change: { off?: boolean; agents?: boolean } } {
  if (which === 'on') return on && view.pendingUpdate ? { kind: 'review' } : { kind: 'set', change: { off: !on } }
  return on ? { kind: 'ask' } : { kind: 'set', change: { agents: false } }
}
