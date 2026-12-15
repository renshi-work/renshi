/**
 * The app log: the last lines main and the window logged, and the last errors, kept in memory in main only. Never
 * attached to crash reports or usage events: the user reads it, and may send it, in Send feedback (features/feedback),
 * a separate, user-reviewed channel (./CLAUDE.md). Paths and web addresses are redacted when a line is written
 * (`redactPaths`, `redactUrls`).
 */

/** An error the app logged: where it came from, its words, and the Sentry event it was reported as, if any. */
export interface LoggedError {
  at: number
  source: string
  message: string
  /** The Sentry event id `reportError` got (the error was also sent as a crash report). */
  eventId?: string
}

const MAX_LINES = 300
const MAX_ERRORS = 50
const MAX_LINE = 2000

/** The folders a path may start with, each with the word it becomes: longest first, so a project inside home wins. */
export type RedactRoots = Array<{ path: string; as: string }>

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * `text` with every known folder replaced by its word (home → `~`, a project → `<project>`, the app → `<app>`, the
 * data folder → `<data>`). Longer roots are replaced first; both slash directions match (Windows).
 */
export function redactPaths(text: string, roots: RedactRoots): string {
  let out = text
  const sorted = roots.filter((r) => r.path.length > 1).sort((a, b) => b.path.length - a.path.length)
  for (const { path, as } of sorted) {
    const trimmed = path.replace(/[\\/]+$/, '')
    const pattern = escape(trimmed).replace(/\\\\|\//g, '[\\\\/]')
    out = out.replace(new RegExp(pattern, 'gi'), as)
  }
  return out
}

const URL_PATTERN = /\b(https?|wss?):\/\/([^\s/?#'"<>()]+)([^\s'"<>()]*)/gi

/**
 * `text` with each web address cut to its scheme and host (`https://example.com/…`): a path or query can hold what
 * the user worked on (an account, a search, a token), the host is what says where it failed.
 */
export function redactUrls(text: string): string {
  return text.replace(URL_PATTERN, (_url, scheme: string, host: string, rest: string) => `${scheme}://${host}${rest && rest !== '/' ? '/…' : rest}`)
}

/** A ring of lines and errors (pure: the clock and roots are given). */
export class AppLog {
  private lines: string[] = []
  private errors: LoggedError[] = []

  constructor(
    private roots: () => RedactRoots,
    private now: () => number = Date.now,
    private limits = { lines: MAX_LINES, errors: MAX_ERRORS }
  ) {}

  private clean(text: string): string {
    const one = redactUrls(redactPaths(text, this.roots()))
    return one.length > MAX_LINE ? `${one.slice(0, MAX_LINE)}…` : one
  }

  /** One line: `level source: text`. */
  line(level: 'info' | 'warn' | 'error', source: string, text: string) {
    const stamp = new Date(this.now()).toISOString()
    this.lines.push(`${stamp} ${level} ${source}: ${this.clean(text)}`)
    if (this.lines.length > this.limits.lines) this.lines.splice(0, this.lines.length - this.limits.lines)
  }

  /** An error: a line and an entry of the errors. */
  error(source: string, message: string, eventId?: string) {
    this.line('error', source, message)
    this.errors.push({ at: this.now(), source, message: this.clean(message), ...(eventId ? { eventId } : {}) })
    if (this.errors.length > this.limits.errors) this.errors.splice(0, this.errors.length - this.limits.errors)
  }

  /** The last errors, oldest first. */
  recentErrors(): LoggedError[] {
    return [...this.errors]
  }

  /** The last lines, oldest first. */
  recentLines(): string[] {
    return [...this.lines]
  }
}

/** Any caught value as one line of text (an Error's stack when it has one). */
export function logText(value: unknown): string {
  if (value instanceof Error) return value.stack || `${value.name}: ${value.message}`
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}
