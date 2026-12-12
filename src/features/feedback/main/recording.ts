import type { RecordingAccess } from '../shared'

/** The OS's leave to record the screen: macOS asks the user once (then it is System Settings'); the others give it. */
export type ScreenAccess = 'granted' | 'denied' | 'not-determined'

/** What a recording of the window needs from the app (index.ts implements it). */
export interface RecordingHost {
  access(): ScreenAccess
  /** Has the OS ask the user (macOS's prompt, shown once), then its answer. */
  ask(): Promise<ScreenAccess>
  /**
   * Whether a relaunch would have the leave: macOS gives a running app the answer it had at launch, so a leave given
   * since shows only to a new process.
   */
  grantedOnRelaunch(): Promise<boolean>
  /** Opens the OS's Screen Recording settings. */
  openSettings(): Promise<void>
  /** Quits and reopens the app, for a leave given since launch. */
  relaunch(): Promise<void>
  /** Lets the window's next request to record the screen record the window itself (`recordingGate`). */
  arm(): void
}

/** How long after Record the window may ask to record itself. */
export const ARM_MS = 10_000

/** The largest recording sent (two minutes at the recorder's rate are ~40 MB; Sentry takes 200 MiB). */
export const MAX_RECORDING_BYTES = 150 * 1024 * 1024

/**
 * One grant at a time: the window's request to record the screen (`setDisplayMediaRequestHandler`) gets the window
 * itself only within `ARM_MS` of Record, and only once. Any other request is refused, as with no handler at all.
 */
export function recordingGate(now: () => number = Date.now) {
  let until = -Infinity
  return {
    arm() {
      until = now() + ARM_MS
    },
    /** Whether a request may record now; spends the grant. */
    take(): boolean {
      const ok = now() <= until
      until = -Infinity
      return ok
    }
  }
}

/** `access` as the row tells it: `relaunch` when the leave was given after launch (it works once Renshi reopens). */
async function told(host: RecordingHost, access: ScreenAccess): Promise<RecordingAccess> {
  if (access === 'granted') return 'granted'
  return (await host.grantedOnRelaunch()) ? 'relaunch' : 'denied'
}

/** Where the leave stands for this app, without asking. */
export const recordingAccess = (host: RecordingHost) => told(host, host.access())

/** Readies a recording: the OS's leave first (asked when never asked), then the grant (only with leave). */
export async function prepareRecording(host: RecordingHost): Promise<RecordingAccess> {
  let access = host.access()
  if (access === 'not-determined') access = await host.ask()
  const result = await told(host, access)
  if (result === 'granted') host.arm()
  return result
}
