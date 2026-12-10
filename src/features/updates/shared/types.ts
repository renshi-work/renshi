/**
 * The updates feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */

/** The app's own updates (features/updates/main/updater.ts): checked in the background, downloaded, installed on restart. */
export interface UpdateState {
  /** The running version. */
  current: string
  /** `unavailable` outside a packaged build or in a Linux .deb install. `ready`: downloaded, installs on restart (or on the next quit). */
  status: 'unavailable' | 'idle' | 'checking' | 'downloading' | 'ready' | 'latest' | 'error'
  /** Why updates are `unavailable`: a development build, or a package the system's installer updates (.deb). */
  unavailable?: 'dev' | 'package'
  /** The new version, while it downloads and once it is ready. */
  version?: string
  error?: string
}
