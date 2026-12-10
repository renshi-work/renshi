import type { Bookmark, HistoryVisit } from '../shared'
import { pageKey } from './browser-suggestions'

/** Helpers for History, the bookmarks bar and the new-tab page. */

/** The icon of the site `url` is on, when the browser has one. */
export function siteIcon(favicons: Record<string, string>, url: string): string | undefined {
  try {
    return favicons[new URL(url).origin]
  } catch {
    return undefined
  }
}

/** The bookmark for this page, if the list has one. */
export function bookmarkFor(bookmarks: Bookmark[], url: string): Bookmark | undefined {
  if (!url) return undefined
  const key = pageKey(url)
  return bookmarks.find((b) => pageKey(b.url) === key)
}

const dayStart = (at: number) => {
  const d = new Date(at)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** "Today", "Yesterday", "Monday 24 November". */
export function dayLabel(start: number, now = Date.now()): string {
  const today = dayStart(now)
  if (start === today) return 'Today'
  if (start === dayStart(today - 1)) return 'Yesterday'
  const sameYear = new Date(start).getFullYear() === new Date(now).getFullYear()
  return new Date(start).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', ...(!sameYear && { year: 'numeric' }) })
}

/** Visits (newest first) cut into days, each with its range for "Clear day". */
export function visitsByDay(visits: HistoryVisit[]): { start: number; end: number; visits: HistoryVisit[] }[] {
  const days: { start: number; end: number; visits: HistoryVisit[] }[] = []
  for (const visit of visits) {
    const start = dayStart(visit.at)
    let day = days[days.length - 1]
    if (!day || day.start !== start) {
      const next = new Date(start)
      next.setDate(next.getDate() + 1)
      day = { start, end: next.getTime(), visits: [] }
      days.push(day)
    }
    day.visits.push(visit)
  }
  return days
}

export const visitTime = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
