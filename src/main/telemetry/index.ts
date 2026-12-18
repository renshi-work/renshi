import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as Sentry from '@sentry/electron/main'
import { app } from 'electron'
import { PostHog } from 'posthog-node'
import { getSettings, onSettingsChange } from '../settings'
import { AppLog, logText, type RedactRoots } from './app-log'
import { keptBreadcrumb, scrubCrash, scrubEvent, scrubSpan } from './scrub'
import { hiddenId } from './hidden-id'
// The feedback Sentry receives: what the user wrote and chose to send, reviewed on screen (features/feedback).
import type { FeedbackSend, FeedbackSpan } from '../../features/feedback/shared'
import type { Track } from '../../shared/core/telemetry-events'

/**
 * Crash reports (Sentry) and usage events (PostHog), always on in a packaged build made with their
 * keys (VITE_SENTRY_DSN / VITE_POSTHOG_KEY: the release workflow, or `.env` locally, see `.env.example`);
 * MAIN_VITE_TELEMETRY=1 turns them on in `pnpm dev` too, to check a setup. The user is identified by a random id per install
 * (`userId`) and the name they gave (`Settings.userName`).
 * Events carry the app version, the build (`release` or `dev`) and the OS plus the few properties passed to `track`: never
 * prompts, page contents, URLs, paths or credentials.
 */

const SENTRY_DSN = import.meta.env.VITE_SENTRY_DSN
const POSTHOG_KEY = import.meta.env.VITE_POSTHOG_KEY
const POSTHOG_HOST = import.meta.env.VITE_POSTHOG_HOST || 'https://eu.i.posthog.com'

/** Release builds, or `pnpm dev` with MAIN_VITE_TELEMETRY=1. */
export const telemetryActive = () => app.isPackaged || import.meta.env.MAIN_VITE_TELEMETRY === '1'

/** The kind of build an event or crash report comes from, so reports can keep to releases. */
const buildKind = () => (app.isPackaged ? 'release' : 'dev')

/** Whether crash reports go to Sentry. */
export const sentryOn = () => !!SENTRY_DSN && telemetryActive()
/** Whether usage events go to PostHog. */
export const posthogOn = () => !!POSTHOG_KEY && telemetryActive()

let posthog: PostHog | null = null
let installId: string | null = null
let hidingKey: string | null = null

/** A random value kept in userData under `name`, made at the first call (a new one next launch if it cannot be written). */
function keptRandom(name: string, make: () => string): string {
  const file = join(app.getPath('userData'), name)
  let value = ''
  try {
    value = readFileSync(file, 'utf8').trim()
  } catch {
    /* first launch */
  }
  if (value) return value
  value = make()
  try {
    writeFileSync(file, value)
  } catch {
    /* a new one next launch */
  }
  return value
}

/** A random id per install, kept in userData: the user's id in Sentry and PostHog. */
export function userId(): string {
  return (installId ??= keptRandom('install-id', randomUUID))
}

/** The key `hiddenId` hashes under: random, kept in userData, never sent. */
const hideKey = () => (hidingKey ??= keptRandom('telemetry-key', () => randomBytes(32).toString('hex')))

/** The name the user gave, if any. */
export const userName = (): string | undefined => getSettings().userName?.trim() || undefined

function posthogClient(): PostHog | null {
  if (!POSTHOG_KEY || !posthogOn()) return null
  posthog ??= new PostHog(POSTHOG_KEY, { host: POSTHOG_HOST, flushAt: 20, flushInterval: 10_000 })
  return posthog
}

/** The name on the user in both services, at launch and whenever it changes. */
let identifiedAs: string | undefined
function identify() {
  const name = userName()
  if (name === identifiedAs) return
  identifiedAs = name
  if (sentryOn()) Sentry.setUser({ id: userId(), username: name })
  if (name) posthogClient()?.identify({ distinctId: userId(), properties: { $set: { name } } })
}

/** Before app ready (Sentry hooks the crash reporter and the renderers at startup). */
export function initTelemetry() {
  if (sentryOn()) {
    Sentry.init({
      dsn: SENTRY_DSN,
      release: `renshi@${app.getVersion()}`,
      environment: buildKind(),
      // No IP address inferred, no URL query or local variable values (they can hold prompts, paths and keys).
      dataCollection: { userInfo: false, urlQueryParams: false, stackFrameVariables: false },
      integrations: (defaults) => defaults.filter((i) => !i.name.startsWith('LocalVariables')),
      // Only Electron's own events, without the pages' URLs (./scrub.ts).
      beforeBreadcrumb: keptBreadcrumb,
      // Tracing for one thing only: the conversation a feedback sends (`sendFeedback`). Every other span is dropped.
      tracesSampler: ({ attributes }) => (attributes?.[FEEDBACK_SPAN] === true ? 1 : 0),
      beforeSendSpan: scrubSpan,
      // Crash reports only, last: no path, no web address, no memory dump.
      beforeSend: (event, hint) => scrubCrash(event, hint, crashRoots())
    })
    // Every event, the feedback and the renderers' included (beforeSend sees errors only).
    Sentry.addEventProcessor(scrubEvent)
  }
  app.whenReady().then(
    () => {
      // The id before the first event, with or without a name yet.
      if (sentryOn()) Sentry.setUser({ id: userId() })
      identify()
      onSettingsChange(identify)
    },
    () => {}
  )
}

/**
 * One usage event of `TelemetryEvents` (`src/shared/core/telemetry-events.ts`), with the app's version, build and OS.
 * A `profile_id` goes as `hiddenId`'s hash: the same profile, the same value, never which one.
 */
export const track: Track = (event, ...[properties]) => {
  const client = posthogClient()
  if (!client) return
  const hidden = properties && 'profile_id' in properties ? { profile_id: hiddenId(hideKey(), properties.profile_id) } : undefined
  client.capture({
    distinctId: userId(),
    event,
    properties: {
      ...properties,
      ...hidden,
      app_version: app.getVersion(),
      build: buildKind(),
      $os: process.platform,
      os_version: process.getSystemVersion(),
      arch: process.arch
    }
  })
}

/**
 * A data file Renshi could not read (kept aside, see platform/json-file.ts): its kind and the error's class only, never
 * its path or content.
 */
export function reportUnreadableFile(kind: string, error: unknown) {
  if (!sentryOn()) return
  const errorClass = error instanceof Error ? error.constructor.name : typeof error
  Sentry.captureMessage('Unreadable data file', { level: 'warning', tags: { file: kind, error: errorClass }, fingerprint: ['unreadable-data-file', kind] })
}

/** An error main caught and handled (the app goes on, or quits with a message); kept in the app log with its event id. */
export function reportError(error: unknown) {
  const eventId = sentryOn() ? Sentry.captureException(error) : undefined
  appLog.error('main', logText(error), eventId)
}

// ---- the app log (./app-log.ts): local only, sent only by the user in Send feedback ----

let logRoots: () => RedactRoots = () => [{ path: app.getPath('home'), as: '~' }]
/** Main's and the window's last lines and errors, paths redacted. */
export const appLog = new AppLog(() => logRoots())

/** The folders the log redacts: the projects' are known to main's composition root only. */
export function setLogRoots(roots: () => RedactRoots) {
  logRoots = roots
}

/** The same folders for a crash report, which must leave even when the projects cannot be read (that may be the crash). */
function crashRoots(): RedactRoots {
  try {
    return logRoots()
  } catch {
    return [{ path: app.getPath('home'), as: '~' }]
  }
}

/**
 * Feeds the app log: main's console.warn / console.error (still printed), uncaught exceptions and unhandled rejections
 * (observed, Electron's own handling unchanged), and crashed window or child processes. Once, at startup.
 */
export function installAppLog() {
  const { warn, error } = console
  console.warn = (...args: unknown[]) => {
    warn(...args)
    appLog.line('warn', 'main', args.map(logText).join(' '))
  }
  console.error = (...args: unknown[]) => {
    error(...args)
    appLog.error('main', args.map(logText).join(' '))
  }
  process.on('uncaughtExceptionMonitor', (err) => appLog.error('main', `Uncaught: ${logText(err)}`))
  process.on('unhandledRejection', (reason) => {
    error('Unhandled rejection:', reason)
    appLog.error('main', `Unhandled rejection: ${logText(reason)}`)
  })
  app.on('render-process-gone', (_event, _contents, details) => appLog.error('renderer', `A page's process ended: ${details.reason} (exit code ${details.exitCode})`))
  app.on('child-process-gone', (_event, details) => appLog.error('main', `A ${details.type} process ended: ${details.reason} (exit code ${details.exitCode})`))
}

/** The attribute that marks a feedback's root span: the only span `tracesSampler` keeps. */
const FEEDBACK_SPAN = 'renshi.feedback'

/** The spans under `parent`, with their own times (`compactTimeline` brought them up to the feedback's). */
function startSpans(spans: FeedbackSpan[], parent: Sentry.Span) {
  for (const s of spans) {
    const span = Sentry.startInactiveSpan({ name: s.name, op: s.op, startTime: s.start, attributes: s.attributes, parentSpan: parent })
    if (s.error) span.setStatus({ code: 2, message: s.error })
    startSpans(s.children, span)
    span.end(s.end)
  }
}

/**
 * Runs `capture` in a new trace whose root holds the conversation's spans, so the feedback it captures carries that
 * trace (Sentry's Trace Preview) and Explore → Agents → Conversations shows the conversation. Without one, as is.
 */
function inFeedbackTrace(trace: FeedbackSend['trace'], capture: () => string): string {
  if (!trace?.spans.length) return capture()
  const now = Date.now() / 1000
  const start = Math.min(now, ...trace.spans.map((s) => s.start))
  return Sentry.startNewTrace(() =>
    Sentry.startSpan({ name: 'feedback conversation', op: 'feedback.conversation', startTime: start, forceTransaction: true, attributes: { [FEEDBACK_SPAN]: true, 'gen_ai.conversation.id': trace.conversationId } }, (root) => {
      startSpans(trace.spans, root)
      const id = capture()
      root.end(Math.max(now, ...trace.spans.map((s) => s.end)))
      return id
    })
  )
}

/**
 * Sends user feedback to Sentry (`captureFeedback`) and waits for Sentry's answer to it (5 s, and 1 s more per MB
 * attached, a recording's upload, up to a minute): `queued` when none came (offline, or the server unreachable:
 * Sentry's offline store keeps it and sends it later). A refusal (4xx/5xx) throws. `ref` is the event id's first 8
 * characters. Refuses when Sentry is off.
 */
export async function sendFeedback(feedback: FeedbackSend): Promise<{ ref: string; queued: boolean }> {
  const client = Sentry.getClient()
  if (!sentryOn() || !client) throw new Error('This build of Renshi cannot send feedback.')
  let id = ''
  let stop = () => {}
  const bytes = feedback.attachments.reduce((sum, a) => sum + (typeof a.data === 'string' ? a.data.length : a.data.byteLength), 0)
  const wait = Math.min(60_000, 5000 + Math.ceil(bytes / 1_000_000) * 1000)
  // The offline transport answers a queued envelope with no status: only a status says it arrived.
  const answer = new Promise<number | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), wait)
    const off = client.on('afterSendEvent', (event, response) => {
      if (!id || event.event_id !== id) return
      clearTimeout(timer)
      resolve(response?.statusCode ?? null)
    })
    stop = () => {
      clearTimeout(timer)
      off()
    }
  })
  id = inFeedbackTrace(feedback.trace, () =>
    Sentry.captureFeedback(
      { message: feedback.message, email: feedback.email, name: userName(), source: feedback.source, tags: { ...feedback.tags, entry: feedback.source } },
      { attachments: feedback.attachments }
    )
  )
  const status = await answer.finally(stop)
  if (status !== null && status >= 400) throw new Error(`The feedback was refused (error ${status}). Try again later.`)
  return { ref: id.slice(0, 8), queued: status === null }
}

/** Sends what is queued (before an update restarts the app); a plain quit may drop the last ~10 s. */
export async function flushTelemetry() {
  await posthog?.shutdown(2000).catch(() => {})
}
