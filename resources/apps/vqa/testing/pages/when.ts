/** When things happened, and who did them, in the words of the lists: "1:46 PM · 14 s · Local · by you". Pure. */
import type { BatchRow } from '../types'
import { duration } from '../words'

const DAY = 24 * 60 * 60 * 1000
const startOfDay = (at: number) => new Date(new Date(at).toDateString()).getTime()

/** "1:46 PM", "Yesterday, 5:12 PM", "Dec 12, 5:12 PM". */
export function clock(at: number, now = Date.now(), locale?: string): string {
  const time = new Date(at).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY)
  if (days === 0) return time
  if (days === 1) return `Yesterday, ${time}`
  return `${new Date(at).toLocaleDateString(locale, { month: 'short', day: 'numeric' })}, ${time}`
}

export const who = (b: Pick<BatchRow, 'startedBy'>) => (b.startedBy === 'agent' ? 'by the agent' : 'by you')

/** A batch's line under its name. `long`: with how long it took. */
export function batchMeta(b: Pick<BatchRow, 'createdAt' | 'durationMs' | 'environment' | 'startedBy' | 'status'>, long = false, now = Date.now()): string {
  const took = long && b.durationMs && b.status !== 'running' && b.status !== 'starting' ? duration(b.durationMs) : undefined
  return [clock(b.createdAt, now), took, b.environment?.name, who(b)].filter(Boolean).join(' · ')
}

/** What the file manager is called here: pages cannot ask Renshi, so they read the user agent. */
export function fileManager(agent = typeof navigator === 'undefined' ? '' : navigator.userAgent): string {
  if (/Mac/.test(agent)) return 'Finder'
  if (/Windows/.test(agent)) return 'File Explorer'
  return 'the file manager'
}
