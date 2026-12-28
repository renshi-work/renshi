import { relativeTime } from '@/lib/time'
import type { ChatgptSkillsView } from '../shared'

/** Settings → Skills' one line about the ChatGPT source: its mark (or a spinner, a warning), its words, its button. */
export interface ChatgptLine {
  mark: 'chatgpt' | 'chatgpt-muted' | 'spinner' | 'warning'
  text: string
  action?: 'Refresh' | 'Try again' | 'Open Agents'
}

/** When the copy was read, to follow "read" or "Checked": "just now", "4 min ago", "at 14:02", "yesterday", "on 18 Nov". */
export function readWhen(at: number, now = Date.now()): string {
  const when = relativeTime(at, now)
  if (now - at < 60 * 60_000) return when
  const day = (t: number) => new Date(t).toDateString()
  if (day(at) === day(now)) return `at ${when}`
  if (day(at) === day(now - 24 * 60 * 60_000)) return 'yesterday'
  return `on ${when}`
}

/** The line for where the ChatGPT skills stand (the canvas's words, Settings → Skills 3e to 3j). */
export function chatgptLine({ status, skills }: ChatgptSkillsView, now = Date.now()): ChatgptLine {
  switch (status.state) {
    case 'signed-out':
      return { mark: 'chatgpt-muted', text: 'Sign in to Codex with ChatGPT to get your ChatGPT skills here.', action: 'Open Agents' }
    case 'reading':
      return { mark: 'spinner', text: 'Reading your ChatGPT skills…' }
    case 'failed':
      return {
        mark: 'warning',
        text: `ChatGPT’s skills could not be read.${status.readAt === undefined ? '' : ` These are the ones read ${readWhen(status.readAt, now)}.`}`,
        action: 'Try again'
      }
    case 'read':
      return skills.length
        ? { mark: 'chatgpt', text: `ChatGPT skills read ${readWhen(status.readAt, now)}.`, action: 'Refresh' }
        : { mark: 'chatgpt', text: `Your ChatGPT account has no skills yet. Checked ${readWhen(status.readAt, now)}.`, action: 'Refresh' }
  }
}
