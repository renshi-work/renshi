import type { UpdateState } from '../shared'
import type { Track } from '../../../shared/core/telemetry-events'

/** Checked this long after launch, then every few hours. */
export const FIRST_CHECK_MS = 10_000
export const CHECK_EVERY_MS = 4 * 60 * 60 * 1000

/** What the updater hears from the release feed (electron-updater in the app, `electronUpdateSource`; a fake in tests). */
export interface UpdateSourceEvents {
  checking(): void
  /** A newer version was found; it downloads at once. */
  available(version: string): void
  notAvailable(): void
  /** The new version downloaded: it installs on restart, or on the next quit. */
  downloaded(version: string): void
  error(message: string): void
}

/** The release feed: finds, downloads and installs new versions. */
export interface UpdateSource {
  /** Downloads what it finds and installs it on quit (a .deb never does: it needs a password); reports to `on` from now on. */
  start(on: UpdateSourceEvents): void
  /** Asks the feed; rejects when it could not (its `error` event says why). */
  check(): Promise<unknown>
  /** Installs the downloaded version while the app still runs, when that needs the user's password (a .deb). False when they cancelled, rejects when it failed. */
  installFirst?(): Promise<boolean>
  /** Quits, installs the downloaded version (unless `installFirst` did) and relaunches. */
  quitAndInstall(): void
}

/** Whether this install can replace itself: yes, `password` once the user typed theirs, or why not (a development build, a macOS build for now, a Linux package of another kind). */
export type UpdateAvailability = 'yes' | 'password' | NonNullable<UpdateState['unavailable']>

/**
 * Windows (NSIS) always can. On Linux the AppImage can, recognized by the `APPIMAGE` variable its runtime sets, and
 * the .deb (`installedFromDeb`) with the user's password. Any other Linux install never offers an update it cannot
 * apply.
 *
 * macOS: temporarily `package` (DUC-1604). release.yml signs the mac build only when the Developer ID secrets
 * (`CSC_LINK`, `APPLE_*`) are set, and they are not yet, so the build is ad-hoc signed and Squirrel.Mac refuses to
 * install an update it cannot match to a signature: "Update" spun forever. The real fix is setting those secrets; once
 * the mac build is signed and notarized, drop the `mac` branch and it updates itself again.
 */
export function updateAvailability(app: { packaged: boolean; mac: boolean; linux: boolean; appImage: boolean; deb: boolean }): UpdateAvailability {
  if (!app.packaged) return 'dev'
  if (app.mac) return 'package'
  if (!app.linux || app.appImage) return 'yes'
  return app.deb ? 'password' : 'package'
}

/** What the updater needs from the app. */
export interface UpdaterHost {
  /** The running version. */
  version: string
  availability: UpdateAvailability
  /** Only asked when `availability` is `yes` or `password`. */
  source(): UpdateSource
  /** Every change of state, for the renderer (the `updates` contract's `changed`). */
  changed(update: UpdateState): void
  track: Track
  /** Whether the app may quit now, once the user was asked about unsaved files. Asked before anything starts to install: an installer already running would not wait. */
  mayQuit(): Promise<boolean>
  /** Sends telemetry still queued, before the app quits to install. */
  flush(): Promise<unknown>
  /** Timers (the global ones in the app). */
  setTimeout(fn: () => void, ms: number): unknown
  setInterval(fn: () => void, ms: number): unknown
}

export interface Updater {
  state(): UpdateState
  /** Starts listening to the feed and the background checks (once, at launch). */
  start(): void
  /** Checks now, unless an update is downloading or ready; resolves with the state after the check. */
  check(): Promise<UpdateState>
  /** Quits, installs and relaunches once an update is `ready` and the user lets the app go; does nothing before. Whether it does; rejects when a .deb could not be installed. */
  install(): Promise<boolean>
}

/**
 * The app's own updates, from the GitHub releases named in electron-builder.yml (`publish`). Checked shortly after
 * launch and every few hours; a new version downloads in the background, then the renderer shows its toast. "Update"
 * quits, installs and relaunches; an update left waiting installs on the next quit anyway (a .deb waits for "Update").
 */
export function createUpdater(host: UpdaterHost): Updater {
  const { availability } = host
  const canUpdate = availability === 'yes' || availability === 'password'
  let state: UpdateState = {
    current: host.version,
    ...(availability === 'yes' || availability === 'password' ? { status: 'idle' } : { status: 'unavailable', unavailable: availability })
  }
  let source: UpdateSource | undefined
  let installing = false

  function set(next: Omit<UpdateState, 'current'>) {
    state = { current: host.version, ...next }
    host.changed(state)
  }

  async function check(): Promise<UpdateState> {
    if (!source || state.status === 'ready' || state.status === 'downloading') return state
    try {
      await source.check()
    } catch {
      /* reported through the source's `error` */
    }
    return state
  }

  return {
    state: () => state,
    start() {
      if (!canUpdate || source) return
      source = host.source()
      source.start({
        checking: () => state.status !== 'ready' && set({ status: 'checking' }),
        available: (version) => set({ status: 'downloading', version }),
        notAvailable: () => set({ status: 'latest' }),
        downloaded: (version) => set({ status: 'ready', version, ...(availability === 'password' && { password: true }) }),
        // A failed background check (offline, rate limit) keeps a downloaded update offered.
        error: (message) => state.status !== 'ready' && set({ status: 'error', error: message })
      })
      host.setTimeout(() => void check(), FIRST_CHECK_MS)
      host.setInterval(() => void check(), CHECK_EVERY_MS)
    },
    check,
    async install() {
      // The app stays in use while a .deb waits for the password: a second Update must not ask for another.
      if (state.status !== 'ready' || !source || installing) return false
      installing = true
      try {
        if (!(await host.mayQuit())) return false
        if (source.installFirst && !(await source.installFirst())) return false
        host.track('update_installed', { from: state.current, to: state.version })
        await host.flush()
        // Restarts into the new version; the windows close (and sessions save) on the way out.
        source.quitAndInstall()
        return true
      } finally {
        installing = false
      }
    }
  }
}
