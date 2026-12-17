import { format, isSameDay, isSameYear } from 'date-fns'
import { personName, type MessageView, type Person } from './types'

/**
 * How the pages write times, sizes and people. Pure (date-fns only), so the tests read it: every function takes `now`
 * where the answer depends on the day.
 */

/** A list row's time: today "14:44", this year "15 Dec", before "15 Dec 2025". */
export function listTime(at: number, now = Date.now()): string {
  const d = new Date(at)
  const today = new Date(now)
  if (isSameDay(d, today)) return format(d, 'HH:mm')
  return format(d, isSameYear(d, today) ? 'd MMM' : 'd MMM yyyy')
}

/** A message's time in a conversation: today "11:08", this year "Tue 15 Dec, 14:08", before "15 Dec 2025, 14:08". */
export function messageTime(at: number, now = Date.now()): string {
  const d = new Date(at)
  const today = new Date(now)
  if (isSameDay(d, today)) return format(d, 'HH:mm')
  return format(d, isSameYear(d, today) ? 'EEE d MMM, HH:mm' : 'd MMM yyyy, HH:mm')
}

/** The details' Date: "Wednesday 16 December 2026, 14:44". */
export function fullDate(at: number): string {
  return format(new Date(at), 'EEEE d MMMM yyyy, HH:mm')
}

/** When the local copy was made: "14:02" today, else "15 Dec, 14:02". */
export function copyTime(at: number, now = Date.now()): string {
  const d = new Date(at)
  return isSameDay(d, new Date(now)) ? format(d, 'HH:mm') : format(d, 'd MMM, HH:mm')
}

/** "1.2 MB", "320 KB", "740 bytes". */
export function sizeText(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} bytes`
}

/** "1 message", "4 messages". */
export function messagesText(n: number): string {
  return n === 1 ? '1 message' : `${n} messages`
}

const same = (a: Person, address?: string) => !!address && a.address.toLowerCase() === address.toLowerCase()

/** One person in a line: "you" for the mailbox's own address. */
function nameIn(p: Person, me?: string): string {
  return same(p, me) ? 'you' : personName(p)
}

/** The line under a message's sender: "to you, Tomás Echeverría, cc Priya Raman, Nadia Haddad". */
export function recipientsLine(m: Pick<MessageView, 'to' | 'cc' | 'bcc'>, me?: string): string {
  const to = m.to.map((p) => nameIn(p, me))
  const parts: string[] = []
  if (to.length) parts.push(`to ${to.join(', ')}`)
  if (m.cc.length) parts.push(`cc ${m.cc.map((p) => nameIn(p, me)).join(', ')}`)
  if (m.bcc.length) parts.push(`bcc ${m.bcc.map((p) => nameIn(p, me)).join(', ')}`)
  return parts.join(', ') || 'to no one'
}

/**
 * Whether Reply all says more than Reply: someone besides the one Reply answers (and besides the user) is on the
 * message. The user's own message answers whom it went to.
 */
export function replyAllUseful(m: Pick<MessageView, 'from' | 'to' | 'cc' | 'replyTo' | 'mine'>, me?: string): boolean {
  const everyone = [m.from, ...m.to, ...m.cc]
  const others = new Set(everyone.filter((p) => !same(p, me) && !(m.mine && p === m.from)).map((p) => p.address.toLowerCase()))
  if (m.mine) return others.size > 1
  const answered = (m.replyTo[0] ?? m.from).address.toLowerCase()
  others.delete(answered)
  others.delete(m.from.address.toLowerCase())
  return others.size > 0
}
