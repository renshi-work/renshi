import type { TranscriptItem } from '../../../../shared/core/transcript'
import type { ChatBranch } from '../../../../shared/core/sessions'
import { copiedIds, userMessageText, type UserItem } from '@/chat/transcript/transcript'

/** One tick of the turn rail and one row of its list: a message the user sent. */
export interface RailTurn {
  /** The user item's id, which is also its scroller item's `messageId`. */
  id: string
  /** The message on one line, as Copy writes it. */
  text: string
  /** Copied from the chat a branch was made from (dimmed, as in the thread). */
  copied: boolean
}

/** The turns of the rail: one per user message, in order (agent-started turns and items before the first message have none). */
export function railTurns(items: TranscriptItem[], branch?: ChatBranch): RailTurn[] {
  const copied = copiedIds(items, branch)
  return items
    .filter((i): i is UserItem => i.kind === 'user')
    .map((i) => ({ id: i.id, text: userMessageText(i).replace(/\s+/g, ' ').trim(), copied: copied.has(i.id) }))
}

/**
 * `railTurns` for `useFromChatItems`: the same array while the user messages are the same objects, so a streamed agent
 * item does not re-render the rail.
 */
export function railTurnsKeeper(branch?: ChatBranch): (items: TranscriptItem[]) => RailTurn[] {
  let seen: TranscriptItem[] | undefined
  let users: TranscriptItem[] = []
  let last: RailTurn[] = []
  return (items) => {
    if (items === seen) return last
    seen = items
    const next = items.filter((i) => i.kind === 'user')
    if (next.length === users.length && next.every((item, i) => item === users[i])) return last
    users = next
    last = railTurns(items, branch)
    return last
  }
}

/** About how many characters a row of the list shows (256 px at the list's text size). */
export const ROW_CHARS = 34
/** How much of the message a row keeps before a match it starts near. */
const CONTEXT_CHARS = 18

/** A row of the list: the message's line, where it starts (a match far in starts it near the match) and the matches. */
export interface TurnRow {
  turn: RailTurn
  /** The text shown, from `start` (with "…" before it when not 0). */
  text: string
  start: number
  /** The matches, as [from, to) offsets in `text`. */
  marks: Array<[number, number]>
}

/**
 * The rows for what is typed in the list's search: case-insensitive, every word must be in the message (any order),
 * each word's matches marked. Nothing typed: every turn, unmarked.
 */
export function searchTurns(turns: RailTurn[], query: string): TurnRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return turns.map((turn) => ({ turn, text: turn.text, start: 0, marks: [] }))
  const rows: TurnRow[] = []
  for (const turn of turns) {
    const lower = turn.text.toLowerCase()
    if (!words.every((w) => lower.includes(w))) continue
    const found: Array<[number, number]> = []
    for (const w of words) {
      for (let at = lower.indexOf(w); at !== -1; at = lower.indexOf(w, at + w.length)) found.push([at, at + w.length])
    }
    const marks = mergeRanges(found)
    const first = marks[0][0]
    // A match past the end of the visible line: the row starts a few characters before it.
    const start = marks[0][1] > ROW_CHARS ? rowStart(turn.text, first) : 0
    rows.push({
      turn,
      text: turn.text.slice(start),
      start,
      marks: marks.map(([from, to]) => [from - start, to - start])
    })
  }
  return rows
}

/** Where a row starts to show a match at `at`: a few words before it, at a word's start. */
function rowStart(text: string, at: number): number {
  const from = Math.max(0, at - CONTEXT_CHARS)
  const space = text.indexOf(' ', from)
  return from === 0 || space === -1 || space >= at ? from : space + 1
}

function mergeRanges(ranges: Array<[number, number]>): Array<[number, number]> {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0])
  const out: Array<[number, number]> = []
  for (const [from, to] of sorted) {
    const last = out.at(-1)
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else out.push([from, to])
  }
  return out
}

/** The rail's ticks: their pitch (8 px, closer as turns add up, down to 4) and how many turns one tick stands for. */
export function railTicks(count: number, height: number): { pitch: number; per: number; ticks: number } {
  if (count <= 0) return { pitch: 8, per: 1, ticks: 0 }
  const room = Math.max(height, 4)
  const pitch = Math.max(4, Math.min(8, Math.floor(room / count)))
  if (count * pitch <= room) return { pitch, per: 1, ticks: count }
  const per = Math.ceil(count / Math.max(1, Math.floor(room / 4)))
  return { pitch: 4, per, ticks: Math.ceil(count / per) }
}

/**
 * Where Previous (-1) or Next (1) goes from the turn on screen: the turn before or after it; nothing before the first;
 * the end of the thread after the last; with no turn on screen (above the first), Next goes to the first.
 */
export function stepTarget(ids: string[], current: string | null, offset: -1 | 1): string | 'end' | null {
  if (!ids.length) return null
  const index = current ? ids.indexOf(current) : -1
  if (index === -1) return offset === 1 ? ids[0] : null
  const next = index + offset
  if (next < 0) return null
  return next >= ids.length ? 'end' : ids[next]
}

/**
 * The turn on screen: the last one to pass the top of the thread (`currentAnchorId`), or the last turn when the thread
 * is at its end. The turn just gone to (`went`, until the user scrolls the thread) wins while it is the one at the top,
 * or, at the end of the thread, while it comes after the one at the top (a turn near the end cannot reach the top).
 */
export function turnOnScreen(currentAnchorId: string | null | undefined, atEnd: boolean, ids: string[], went: string | null = null): string | null {
  if (!ids.length) return null
  const wentAt = went ? ids.indexOf(went) : -1
  if (wentAt !== -1) {
    if (went === currentAnchorId) return went
    if (atEnd && wentAt > (currentAnchorId ? ids.indexOf(currentAnchorId) : -1)) return went
  }
  if (atEnd) return ids[ids.length - 1]
  return currentAnchorId && ids.includes(currentAnchorId) ? currentAnchorId : null
}
