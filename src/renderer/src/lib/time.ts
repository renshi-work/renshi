const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

/** "18 Nov", in the user's own format. */
export const shortDate = (at: number): string => dateFormat.format(at)

/** "just now", "2 min ago", "14:02", "Yesterday", "18 Nov". */
export function relativeTime(at: number, now = Date.now()): string {
  const diff = now - at
  if (diff < 45_000) return 'just now'
  if (diff < 60 * 60_000) return `${Math.max(1, Math.round(diff / 60_000))} min ago`
  const date = new Date(at)
  const today = new Date(now)
  if (date.toDateString() === today.toDateString()) return timeFormat.format(date)
  const yesterday = new Date(now - 24 * 60 * 60_000)
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return dateFormat.format(date)
}
