import type { UpdateState } from '../shared'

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
  /** Downloads what it finds and installs it on quit; reports to `on` from now on. */
  start(on: UpdateSourceEvents): void
  /** Asks the feed; rejects when it could not (its `error` event says why). */
  check(): Promise<unknown>
  /** Quits, installs the downloaded version and relaunches. */
  quitAndInstall(): void
}

/** Whether this install can replace itself: yes, or why not (a development build, a package the system's installer updates). */
export type UpdateAvailability = 'yes' | NonNullable<UpdateState['unavailable']>

/**
 * macOS (zip) and Windows (NSIS) always can. On Linux only the AppImage can, recognized by the `APPIMAGE` variable its
 * runtime sets: a .deb install (electron-updater could only `dpkg -i` the next one behind a root password prompt) is
 * updated by installing the new .deb, so it never offers an update it cannot apply.
 */
export function updateAvailability(app: { packaged: boolean; linux: boolean; appImage: boolean }): UpdateAvailability {
  if (!app.packaged) return 'dev'
  return app.linux && !app.appImage ? 'package' : 'yes'
}

/** What the updater needs from the app. */
export interface UpdaterHost {
  /** The running version. */
  version: string
  availability: UpdateAvailability
  /** Only asked when `availability` is `yes`. */
  source(): UpdateSource
  /** Every change of state, for the renderer (the `updates` contract's `changed`). */
  changed(update: UpdateState): void
  track(event: string, properties?: Record<string, string | undefined>): void
  /** Whether the app may quit now, once the user was asked about unsaved files. Asked before anything starts to install: an installer already running would not wait. */
  mayQuit(): Promise<boolean>
  /** Sends telemetry and traces still queued, before the app quits to install. */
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
  /** Quits, installs and relaunches once an update is `ready` and the user lets the app go; does nothing before. Whether it does. */
  install(): Promise<boolean>
}

/**
 * The app's own updates, from the GitHub releases named in electron-builder.yml (`publish`). Checked shortly after
 * launch and every few hours; a new version downloads in the background, then the renderer shows its toast. "Update"
 * quits, installs and relaunches; an update left waiting installs on the next quit anyway.
 */
export function createUpdater(host: UpdaterHost): Updater {
  const canUpdate = host.availability === 'yes'
  let state: UpdateState = {
    current: host.version,
    ...(host.availability === 'yes' ? { status: 'idle' } : { status: 'unavailable', unavailable: host.availability })
  }
  let source: UpdateSource | undefined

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
        downloaded: (version) => set({ status: 'ready', version }),
        // A failed background check (offline, rate limit) keeps a downloaded update offered.
        error: (message) => state.status !== 'ready' && set({ status: 'error', error: message })
      })
      host.setTimeout(() => void check(), FIRST_CHECK_MS)
      host.setInterval(() => void check(), CHECK_EVERY_MS)
    },
    check,
    async install() {
      if (state.status !== 'ready' || !source) return false
      if (!(await host.mayQuit())) return false
      host.track('update_installed', { from: state.current, to: state.version })
      await host.flush()
      // Restarts into the new version; the windows close (and sessions save) on the way out.
      source.quitAndInstall()
      return true
    }
  }
}
