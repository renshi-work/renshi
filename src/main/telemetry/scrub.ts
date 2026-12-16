import type { Breadcrumb, ErrorEvent, Event, EventHint } from '@sentry/electron/main'
import { redactPaths, type RedactRoots } from './app-log'

/**
 * What Sentry's SDK adds to every event by itself, cut down to what names no one's things: crash reports and Send
 * feedback alike (index.ts installs both in `Sentry.init`). Crash reports also lose the paths and web addresses in
 * their own words (`scrubCrash`); a feedback keeps its text, which the user read before sending it.
 */

/** Electron's own app and window events, and child processes that ended. Without their data. */
const KEPT_CRUMBS = new Set(['electron', 'child_process'])

/**
 * The breadcrumbs kept, without their `data`. That data holds the page a browser loaded (its URL) and a program's
 * path. The rest go: console lines (they can quote prompts and paths), requests (their URLs), clicks and navigation.
 */
export function keptBreadcrumb(crumb: Breadcrumb): Breadcrumb | null {
  if (!crumb.category || !KEPT_CRUMBS.has(crumb.category)) return null
  const { data: _data, ...kept } = crumb
  return kept
}

/**
 * Every event on its way out (main's, the renderers' relayed by main, the feedback). Its breadcrumbs go through
 * `keptBreadcrumb` again: renderer events bring their own. It also loses the timezone and the boot time.
 */
export function scrubEvent<E extends Event>(event: E): E {
  if (event.breadcrumbs) event.breadcrumbs = event.breadcrumbs.map(keptBreadcrumb).filter((c): c is Breadcrumb => c !== null)
  const contexts = event.contexts
  if (contexts?.culture) delete contexts.culture.timezone
  if (contexts?.device) delete contexts.device.boot_time
  return event
}

/**
 * Every span on its way out (only a feedback's conversation is sampled: index.ts). Event processors skip spans, and
 * the SDK copies the same contexts onto a trace's root span as attributes: it loses the timezone and boot time too.
 */
export function scrubSpan<S extends { attributes?: Record<string, unknown> }>(span: S): S {
  if (span.attributes) {
    delete span.attributes['culture.timezone']
    delete span.attributes['device.boot_time']
  }
  return span
}

/** Any address with a scheme, but `app:///`: Renshi's own files, as Sentry's SDK names them (source maps need them). */
const ADDRESS = /\b(?!app:\/\/\/)[a-z][a-z0-9+.-]{0,30}:\/\/[^\s'"`<>]+/gi
/** A Git remote over ssh (`git@github.com:acme/shop.git`). */
const SSH_REMOTE = /\b[\w.-]{1,64}@[\w.-]{1,253}:[\w./~-]+/g
/**
 * The rest of a path, after its first folder: names with spaces are followed up to the last slash of the line, a quote
 * ends it. It may take a few words too many, never one too few.
 */
const REST = String.raw`(?:[^\\/\n'"\`]*[\\/]+)*[^\s\\/'"\`]*`
/** What follows a folder `redactPaths` named: the user's own folders and files. Renshi's (`<app>`) stay. */
const NAMED_REST = new RegExp(String.raw`(~|<(?!app>)[a-z-]+>)[^\s\\/'"\`:]*[\\/]+${REST}`, 'g')
/** Any other absolute path: `C:\\…`, `\\\\server\\…`, `/two/parts` (one part alone may be a "/" command). */
const ABSOLUTE = new RegExp(String.raw`app:\/\/\/[^\s'"\`]*|(?<![\w.~>\\/-])(?:[a-z]:[\\/]+|\\\\+|\/[^\s\\/'"\`]+[\\/]+)${REST}`, 'gi')

/** `text` without web addresses nor absolute paths: the known folders by name (`<project>/…`), the others `<path>`. */
export function scrubText(text: string, roots: RedactRoots): string {
  return redactPaths(text.replace(ADDRESS, '<url>').replace(SSH_REMOTE, '<url>'), roots)
    .replace(NAMED_REST, '$1/…')
    .replace(ABSOLUTE, (path) => (path.toLowerCase().startsWith('app:///') ? path : '<path>'))
}

/** Every text in a value, scrubbed, in a copy. */
function scrubDeep<T>(value: T, scrub: (text: string) => string): T {
  if (typeof value === 'string') return scrub(value) as T
  if (Array.isArray(value)) return value.map((v: unknown) => scrubDeep(v, scrub)) as T
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrubDeep(v, scrub)])) as T
}

/**
 * A crash report on its way out (`beforeSend`: main's and the windows', after every processor; never a feedback): no
 * web address nor absolute path is left in its messages, stack, tags and contexts (a crashed page's address is one).
 * The user stays as `identify` set it. A native crash loses its memory dump, which holds the process's whole environment
 * (the API keys of the user's shell) and what its page showed: the process and the reason are what it reports.
 */
export function scrubCrash(event: ErrorEvent, hint: EventHint, roots: RedactRoots): ErrorEvent {
  hint.attachments = []
  const scrub = (text: string) => scrubText(text, roots)
  // The SDK's own working objects, live and cyclic: it takes them off before sending.
  const { user, sdkProcessingMetadata, ...rest } = event
  for (const { stacktrace } of rest.exception?.values ?? [])
    for (const frame of stacktrace?.frames ?? []) {
      if (!frame.filename || scrub(frame.filename) === frame.filename) continue
      // A file outside Renshi: its lines are not ours to send.
      delete frame.pre_context
      delete frame.context_line
      delete frame.post_context
    }
  // Without its dump a native crash has no words to be listed and grouped by.
  if (rest.platform === 'native' && !rest.message && !rest.exception)
    rest.message = `Crash: ${String(rest.tags?.['event.process'] ?? 'unknown')} process (${String(rest.tags?.['exit.reason'] ?? 'found at launch')})`
  return { ...scrubDeep(rest, scrub), ...(user && { user }), ...(sdkProcessingMetadata && { sdkProcessingMetadata }) }
}
