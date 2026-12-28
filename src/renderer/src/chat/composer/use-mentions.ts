import { useEffect, useState } from 'react'
import type { CodexPlugin } from '../../../../features/codex-plugins/shared'
import type { FileMatch } from '../../../../features/project-files/shared'
import { mentionQuery, mentionRank } from '../../../../shared/core/mentions'

/** The @ menu's groups, in the order they show. */
export const MENTION_GROUPS = ['Plugins', 'Artifacts', 'Captures', 'Uploads', 'Downloads', 'Tests', 'Files'] as const
export type MentionGroup = (typeof MENTION_GROUPS)[number]
/** The groups of the session's own things (a kind's `mention`). */
export type SessionMentionGroup = Exclude<MentionGroup, 'Plugins' | 'Files'>

/** Something of the session the @ menu offers. */
export interface MentionCandidate {
  key: string
  group: SessionMentionGroup
  title: string
  /** One muted fact: what it is, or where. */
  fact: string
  /** For "newest first". */
  at: number
  /** Already in the message. */
  attached?: boolean
}

/** A row of the menu: a Codex plugin, a session item, or a project file or folder. */
export type MentionItem =
  | { kind: 'plugin'; key: string; group: 'Plugins'; title: string; fact: string; plugin: CodexPlugin; attached?: boolean }
  | ({ kind: 'item' } & MentionCandidate)
  | { kind: 'file'; key: string; group: 'Files'; title: string; fact: string; file: FileMatch }

/** Rows: every plugin, then the session's newest with a bare "@"; with a query, up to 3 per group, then up to 8 files. */
const NEWEST = 6
const PER_GROUP = 3

const baseName = (path: string) => path.split('/').pop() || path
const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')

/**
 * The menu's rows for `query` (what follows "@"), in group order: the chat's Codex `plugins` (all of them with a bare
 * "@", else the 3 best by display name and name), the session's `candidates` (its newest, else the 3 best of each
 * group), then the project `files` found for a query. A folder's query ("src/") lists only its files.
 * `inMessage`: the plugin ids already in the message.
 */
export function mentionItems(
  query: string,
  { candidates, plugins = [], inMessage, files }: { candidates: readonly MentionCandidate[]; plugins?: readonly CodexPlugin[]; inMessage?: ReadonlySet<string>; files?: readonly FileMatch[] | null }
): MentionItem[] {
  const q = query.trim()
  const items: MentionItem[] = []
  const plugin = (p: CodexPlugin): MentionItem => ({ kind: 'plugin', key: `plugin:${p.id}`, group: 'Plugins', title: p.displayName, fact: p.description ?? '', plugin: p, attached: inMessage?.has(p.id) })
  if (!q) {
    items.push(...plugins.map(plugin))
    for (const c of [...candidates].sort((a, b) => b.at - a.at).slice(0, NEWEST)) items.push({ kind: 'item', ...c })
  } else if (!q.endsWith('/')) {
    plugins
      .map((p, i) => ({ p, i, rank: mentionRank(p.displayName, p.name, q) }))
      .filter(({ rank }) => rank >= 0)
      .sort((a, b) => a.rank - b.rank || a.i - b.i)
      .slice(0, PER_GROUP)
      .forEach(({ p }) => items.push(plugin(p)))
    for (const group of MENTION_GROUPS) {
      if (group === 'Plugins' || group === 'Files') continue
      candidates
        .filter((c) => c.group === group)
        .map((c) => ({ c, rank: mentionRank(c.title, c.title, q) }))
        .filter(({ rank }) => rank >= 0)
        .sort((a, b) => a.rank - b.rank || b.c.at - a.c.at)
        .slice(0, PER_GROUP)
        .forEach(({ c }) => items.push({ kind: 'item', ...c }))
    }
  }
  if (q && files) {
    for (const file of files) {
      items.push({ kind: 'file', key: `file:${file.path}`, group: 'Files', title: baseName(file.file), fact: parentOf(file.file), file })
    }
  }
  return items
}

/**
 * The composer's @ menu: open while the caret ends an "@word" that starts a word, listing what can be attached
 * (`plugins`, the chat's Codex plugins; `candidates`, the session's) and the project's files (`search`, asked of main as the query changes). The field keeps
 * focus; its keys go through `onKeyDown` first. `onPick` gets the row and the length of "@query" to replace;
 * `onQuery` the query to write instead of "@query": a folder whose contents to list ("@src/", → or the row's arrow),
 * or, with ←, where that came from.
 */
export function useMentions({
  scope,
  text,
  caret,
  focused,
  candidates,
  plugins,
  pluginsInMessage,
  search,
  onPick,
  onQuery
}: {
  scope: string
  text: string
  caret: number
  focused: boolean
  candidates: MentionCandidate[]
  /** The chat's Codex plugins, once read (none: no Plugins rows). */
  plugins?: readonly CodexPlugin[]
  /** The ids of the plugins already in the message. */
  pluginsInMessage?: ReadonlySet<string>
  search: (query: string) => Promise<FileMatch[]>
  onPick: (item: MentionItem, length: number) => void
  onQuery: (query: string, length: number) => void
}) {
  const at = focused ? mentionQuery(text, caret) : null
  const [dismissed, setDismissed] = useState<string | null>(null)
  const token = at ? `${scope}:${at.start}` : null
  const open = !!at && dismissed !== token
  // Esc closes the menu for that "@" only while it is there: deleted and typed again, it opens again.
  if (dismissed !== null && token === null) setDismissed(null)
  const query = at?.query ?? ''
  const [files, setFiles] = useState<{ query: string; list: FileMatch[] } | null>(null)
  // The highlighted row for a query; `key` picks it once that query's rows arrive (the folder ← came out of).
  const [nav, setNav] = useState<{ query: string; index: number; key?: string }>({ query: '', index: 0 })
  // Each folder opened in this "@", with the query it was opened from, so ← goes back the same way.
  const [trail, setTrail] = useState<{ token: string | null; steps: { from: string; to: string; key: string }[] }>({ token: null, steps: [] })
  const steps = trail.token === token ? trail.steps : []

  // Files once a letter is typed, after a short pause.
  useEffect(() => {
    if (!open || !query.trim()) return
    let cancelled = false
    const timer = setTimeout(() => {
      search(query)
        .then((list) => !cancelled && setFiles({ query, list }))
        .catch(() => !cancelled && setFiles({ query, list: [] }))
    }, 120)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // `search` follows `scope`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query, scope])

  // The last answer for files stays up while the next one comes, so the list does not flicker.
  const items = open ? mentionItems(query, { candidates, plugins, inMessage: pluginsInMessage, files: files?.list }) : []
  const keyed = nav.query === query && nav.key ? items.findIndex((i) => i.key === nav.key) : -1
  const active = keyed !== -1 ? keyed : nav.query === query ? Math.min(nav.index, Math.max(items.length - 1, 0)) : 0
  const length = query.length + 1

  const drill = (item: Extract<MentionItem, { kind: 'file' }>) => {
    const to = `${item.file.file}/`
    setTrail({ token, steps: [...steps, { from: query, to, key: item.key }] })
    onQuery(to, length)
  }

  /** ← in a folder's list: back to the query it was opened from, else up one folder ("a/b/" → "a/", "a/" → "a"). */
  const back = () => {
    const last = steps.at(-1)
    if (last && last.to === query) {
      setTrail({ token, steps: steps.slice(0, -1) })
      setNav({ query: last.from, index: 0, key: last.key })
      onQuery(last.from, length)
      return
    }
    const folder = query.slice(0, -1)
    const up = folder.includes('/') ? `${folder.slice(0, folder.lastIndexOf('/'))}/` : folder
    setNav({ query: up, index: 0 })
    onQuery(up, length)
  }

  const pick = (item: MentionItem) => {
    setDismissed(null)
    onPick(item, length)
  }

  const onKeyDown = (e: KeyboardEvent): boolean => {
    if (!open || e.isComposing) return false
    if (e.key === 'Escape') {
      e.preventDefault()
      setDismissed(token)
      return true
    }
    // Only while a folder is listed and the caret ends the "@query": elsewhere ← moves the caret as usual.
    if (e.key === 'ArrowLeft' && query.endsWith('/') && !e.shiftKey && !e.metaKey && !e.altKey && !e.ctrlKey) {
      e.preventDefault()
      back()
      return true
    }
    if (!items.length) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setNav({ query, index: (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length })
      return true
    }
    const item = items[active]
    if (e.key === 'ArrowRight' && item.kind === 'file' && item.file.type === 'dir') {
      e.preventDefault()
      drill(item)
      return true
    }
    if ((e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) || e.key === 'Tab') {
      e.preventDefault()
      pick(item)
      return true
    }
    return false
  }

  return {
    open,
    items,
    active,
    loading: open && !!query.trim() && files?.query !== query && !items.length,
    setActive: (index: number) => setNav({ query, index }),
    pick,
    drill,
    onKeyDown
  }
}
