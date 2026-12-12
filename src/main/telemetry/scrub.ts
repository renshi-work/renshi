import type { Breadcrumb, Event } from '@sentry/electron/main'

/**
 * What Sentry's SDK adds to every event by itself, cut down to what names no one's things: crash reports and Send
 * feedback alike (index.ts installs both in `Sentry.init`).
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
