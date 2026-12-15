import type { McpPlace, McpServerRow, McpStatus } from '../shared'

/** What the list of MCP servers says: its words, its glyphs, the icon's dot, and which problems the user has seen. */

/** From this many servers the list has a search field and says how many there are. */
export const SEARCH_FROM = 12

export type Glyph = 'ok' | 'warning' | 'failed'

const STATUS: Record<McpStatus, { word: string; glyph?: Glyph }> = {
  connected: { word: 'Connected', glyph: 'ok' },
  used: { word: 'Used', glyph: 'ok' },
  checking: { word: 'Checking' },
  'needs-sign-in': { word: 'Needs sign-in', glyph: 'warning' },
  failed: { word: 'Failed', glyph: 'failed' },
  'not-used': { word: 'Not used' },
  'key-refused': { word: 'Key refused', glyph: 'warning' },
  unreachable: { word: 'Unreachable', glyph: 'failed' },
  missing: { word: 'Missing' },
  // Nothing known, nothing said.
  unknown: { word: '' }
}

export function statusOf({ status, tools }: Pick<McpServerRow, 'status' | 'tools'>): { word: string; glyph?: Glyph } {
  if (status !== 'connected' || tools === undefined) return STATUS[status]
  return { word: `${tools} ${tools === 1 ? 'tool' : 'tools'}`, glyph: 'ok' }
}

/** What a click opens, and whether it leaves Renshi. */
export function destinationOf(place: McpPlace): { word: string; leaves: boolean } {
  switch (place.kind) {
    case 'claude.ai':
      return { word: 'Open claude.ai', leaves: true }
    case 'sign-in':
      return { word: 'Sign in', leaves: true }
    case 'agent-file':
      return { word: `Open ${place.name}`, leaves: true }
    case 'project-file':
      return { word: `Open ${place.name}`, leaves: false }
    case 'app':
    case 'profile':
      return { word: 'Open in Settings', leaves: false }
  }
}

/** The title of the error when a place did not open. */
export const openFailure = (row: McpServerRow): string =>
  row.place?.kind === 'sign-in' ? `Could not sign in to ${row.name}` : `Could not open ${row.place?.kind === 'agent-file' ? row.place.name : 'claude.ai'}`

/** The card's text in one sentence, for screen readers. */
export function describe(row: McpServerRow): string {
  const opens = row.place && destinationOf(row.place).word
  return [row.reason, row.where, opens].filter(Boolean).join('. ').replaceAll('..', '.')
}

/** The letter of a server without a logo: the connector's for "claude.ai Sentry". */
export const letterName = (name: string): string => name.replace(/^claude\.ai\s+(?=\S)/i, '').replace(/^[^\p{L}\p{N}]+(?=.)/u, '')

/** While a check runs, the user's own servers it reconnects read "Checking". */
export const whileChecking = (rows: McpServerRow[]): McpServerRow[] =>
  rows.map((row) => (row.owner === 'own' && (row.status === 'failed' || row.status === 'needs-sign-in') ? { ...row, status: 'checking', reason: undefined } : row))

export const matching = (rows: McpServerRow[], search: string): McpServerRow[] => {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  return rows.filter((row) => words.every((word) => row.name.toLowerCase().includes(word)))
}

/** The rows in the order they had when the list opened; those that came since go last. */
export function inOrder(rows: McpServerRow[], order: string[]): McpServerRow[] {
  const at = (row: McpServerRow) => {
    const index = order.indexOf(row.id)
    return index === -1 ? order.length : index
  }
  return [...rows].sort((a, b) => at(a) - at(b))
}

// ---- the dot -----------------------------------------------------------------

const PROBLEM: Partial<Record<McpStatus, 'warning' | 'failed'>> = { 'needs-sign-in': 'warning', 'key-refused': 'warning', failed: 'failed', unreachable: 'failed' }

/** A problem the user has seen: `<agent>:<row id>:<status>`. */
const seenKey = (agent: string, row: McpServerRow) => `${agent}:${row.id}:${row.status}`

/** The problems now seen: a server that works again forgets its own; `opened` adds those in the list. The same array when nothing changed. */
export function nowSeen(seen: string[], agent: string, rows: McpServerRow[], opened: boolean): string[] {
  const works = rows.filter((row) => row.status === 'connected' || row.status === 'used').map((row) => `${agent}:${row.id}:`)
  const kept = seen.filter((key) => !works.some((prefix) => key.startsWith(prefix)))
  const added = opened ? rows.filter((row) => PROBLEM[row.status]).map((row) => seenKey(agent, row)).filter((key) => !kept.includes(key)) : []
  return added.length || kept.length !== seen.length ? [...kept, ...added] : seen
}

/** The icon: its dot for problems the user has not seen (a failure wins over a sign-in), and its name. */
export function iconOf(rows: McpServerRow[], agent: string, seen: string[]): { dot?: 'warning' | 'failed'; label: string } {
  const fresh = rows.filter((row) => PROBLEM[row.status] && !seen.includes(seenKey(agent, row)))
  const count = (words: string, statuses: McpStatus[]) => {
    const n = fresh.filter((row) => statuses.includes(row.status)).length
    return n ? [`${n} ${n > 1 && words === 'needs sign-in' ? 'need sign-in' : words}`] : []
  }
  const parts = [...count('failed', ['failed']), ...count('unreachable', ['unreachable']), ...count('key refused', ['key-refused']), ...count('needs sign-in', ['needs-sign-in'])]
  const dot = fresh.some((row) => PROBLEM[row.status] === 'failed') ? 'failed' : fresh.length ? 'warning' : undefined
  return { ...(dot && { dot }), label: ['MCP servers', ...parts].join(', ') }
}
