import { DownloadError } from './crx'

/**
 * Store extensions' updates: which have a newer version (Google's update service, the JSON protocol Chrome speaks), and
 * when to ask (with each identity's first browser of a launch, then every 5 hours). What an update does (silent, or
 * waiting for a review when it asks for more) is the installer's (`install.ts`).
 */

export const UPDATE_EVERY_MS = 5 * 60 * 60 * 1000

const UPDATE_URL = 'https://update.googleapis.com/service/update2/json'

/**
 * `RENSHI_EXTENSION_STORE`: a loopback server standing in for Google's update service (`pnpm try` checks of updates:
 * scripts/fixtures/browser-extensions/fake-store.cjs), in a build that is not packaged (`app.isPackaged`). Anything
 * else is ignored: downloads are checked all the same.
 */
export function storeOverride(value: string | undefined, packaged: boolean): string | undefined {
  return !packaged && value && /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(value) ? value : undefined
}

/** -1, 0 or 1: Chrome versions are up to four dot-separated numbers. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0)
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length, 4); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d < 0 ? -1 : 1
  }
  return 0
}

export interface UpdateCheckOptions {
  fetch: typeof fetch
  chromeVersion: string
  /** `mac`, `win`, `linux`. */
  platform: string
  arch: string
  /** Another origin than Google's (`storeOverride`). */
  origin?: string
}

/**
 * The newer versions the store has of `extensions` (id → version), only those newer than what is installed. The service
 * answers `noupdate` when the version is sent, so it is asked for each one's latest and the versions compared here.
 * Throws a `DownloadError` when it does not answer.
 */
export async function findUpdates(extensions: { id: string; version: string }[], options: UpdateCheckOptions): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  if (!extensions.length) return found
  const body = {
    request: {
      '@updater': 'renshi',
      acceptformat: 'crx3',
      app: extensions.map((e) => ({ appid: e.id, updatecheck: {} })),
      os: { platform: options.platform, arch: options.arch },
      prodversion: options.chromeVersion,
      protocol: '3.1',
      requestid: crypto.randomUUID()
    }
  }
  let text: string
  try {
    const response = await options.fetch(options.origin ? `${options.origin}/service/update2/json` : UPDATE_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Goog-Update-Interactivity': 'bg',
        'X-Goog-Update-AppId': extensions.map((e) => e.id).join(','),
        'X-Goog-Update-Updater': `chromiumcrx-${options.chromeVersion}`
      },
      body: JSON.stringify(body)
    })
    if (!response.ok) throw new Error(`status ${response.status}`)
    text = await response.text()
  } catch (err) {
    throw new DownloadError('The Chrome Web Store did not answer.', { cause: err })
  }
  let apps: unknown
  try {
    apps = (JSON.parse(text.replace(/^\)\]\}'\n?/, '')) as { response?: { app?: unknown } }).response?.app
  } catch {
    throw new DownloadError('The Chrome Web Store did not answer.')
  }
  for (const app of Array.isArray(apps) ? apps : []) {
    const entry = app as { appid?: unknown; updatecheck?: { status?: unknown; manifest?: { version?: unknown } } }
    const installed = extensions.find((e) => e.id === entry.appid)
    const version = entry.updatecheck?.manifest?.version
    if (!installed || entry.updatecheck?.status !== 'ok' || typeof version !== 'string') continue
    if (compareVersions(installed.version, version) < 0) found.set(installed.id, version)
  }
  return found
}

/**
 * Checks each identity's store extensions once it is started (its first browser of the launch), then every 5 hours
 * while the app runs. `check` does the work and never throws.
 */
export class UpdateSchedule {
  private started = new Set<string>()
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(
    private check: (identity: string) => Promise<void>,
    private every = UPDATE_EVERY_MS
  ) {}

  /** The identity's first browser of the launch: checked now, then with the others every 5 hours. */
  start(identity: string) {
    if (this.started.has(identity)) return
    this.started.add(identity)
    void this.check(identity)
    if (!this.timer) {
      this.timer = setInterval(() => {
        for (const id of this.started) void this.check(id)
      }, this.every)
      this.timer.unref?.()
    }
  }

  /** The identity was deleted. */
  stop(identity: string) {
    this.started.delete(identity)
    if (!this.started.size && this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }
}
