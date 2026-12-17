/**
 * Which included apps marked `"preinstalled": true` this launch installs. Each is decided once, its id then kept in
 * `Settings.preinstalledApps`: one the user uninstalled does not come back.
 */

/** What the saved sessions and settings say of the user, looked for only when an app waits to be decided. */
export interface UsageFacts {
  /** Renshi's first launch for this user. */
  newUser: boolean
  /** A test batch in any session, started by the user or an agent. */
  testBatch: boolean
  /** Test cases went out with a message. */
  testCases: boolean
  /** A Playwright config chosen in Project settings. One merely found in a project is no proof. */
  testConfig: boolean
}

/** What shows that someone who had Renshi before an app came with it used what it took over; an app not here is for new users only. */
const USED: Record<string, (facts: UsageFacts) => boolean> = {
  'vqa/testing': (facts) => facts.testBatch || facts.testCases || facts.testConfig
}

/** The marked apps not decided yet. */
export const undecidedApps = (marked: readonly string[], decided: readonly string[] | undefined): string[] => marked.filter((id) => !decided?.includes(id))

/** Those to install of the undecided ones: all for a new user; for anyone else those they used before, unless installed already. */
export const appsToPreinstall = (undecided: readonly string[], installed: readonly string[], facts: UsageFacts): string[] =>
  undecided.filter((id) => !installed.includes(id) && (facts.newUser || (Object.hasOwn(USED, id) && USED[id](facts))))

/** Included apps not ready to be offered: Testing, until it takes over from the Test Cases and Test Results tabs. */
const NOT_READY = new Set(['vqa/testing'])

/** Whether the Marketplace lists an included app: one not ready only in a development build (`pnpm dev`), or once installed. */
export const includedAppOffered = (id: string, installed: boolean, dev: boolean) => installed || dev || !NOT_READY.has(id)
