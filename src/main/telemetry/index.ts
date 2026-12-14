import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as Sentry from '@sentry/electron/main'
import { app } from 'electron'
import { PostHog } from 'posthog-node'
import { getSettings, onSettingsChange } from '../settings'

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

/** A random id per install, kept in userData: the user's id in Sentry and PostHog. */
export function userId(): string {
  if (installId) return installId
  const file = join(app.getPath('userData'), 'install-id')
  try {
    installId = readFileSync(file, 'utf8').trim()
  } catch {
    /* first launch */
  }
  if (!installId) {
    installId = randomUUID()
    try {
      writeFileSync(file, installId)
    } catch {
      /* a new id next launch */
    }
  }
  return installId
}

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
      // Console lines can quote prompts, pages and paths.
      beforeBreadcrumb: (crumb) => (crumb.category === 'console' ? null : crumb)
    })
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

/** One usage event. Properties are counts, ids of our own (agents, models) and flags only. */
export function track(event: string, properties: Record<string, string | number | boolean | undefined> = {}) {
  posthogClient()?.capture({
    distinctId: userId(),
    event,
    properties: {
      ...properties,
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

/** An error main caught and handled (the app goes on, or quits with a message). */
export function reportError(error: unknown) {
  if (sentryOn()) Sentry.captureException(error)
}

/** Sends what is queued (before an update restarts the app); a plain quit may drop the last ~10 s. */
export async function flushTelemetry() {
  await posthog?.shutdown(2000).catch(() => {})
}
