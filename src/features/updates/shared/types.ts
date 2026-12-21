/**
 * The updates feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */

/** The app's own updates (features/updates/main/updater.ts): checked in the background, downloaded, installed on restart. */
export interface UpdateState {
  /** The running version. */
  current: string
  /** `unavailable` outside a packaged build, on macOS for now (unsigned build), or in a Linux install other than the AppImage and the .deb. `ready`: downloaded, installs on restart (or on the next quit, but for a .deb). */
  status: 'unavailable' | 'idle' | 'checking' | 'downloading' | 'ready' | 'latest' | 'error'
  /** Why updates are `unavailable`: a development build, or an install nothing here can replace (macOS for now, a Linux install of another kind). */
  unavailable?: 'dev' | 'package'
  /** The new version, while it downloads and once it is ready. */
  version?: string
  /** Once `ready`: the system asks for the user's password to install it (a .deb). */
  password?: true
  error?: string
}
