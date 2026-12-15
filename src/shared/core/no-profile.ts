import type { AgentProfile } from './profiles'

/** "No profile": the CLI runs with nothing from a profile (a leaf, so the agents feature and the tools gating can read it). */
export const NO_PROFILE_ID = 'none'

export const isNoProfile = (profile: Pick<AgentProfile, 'id'>) => profile.id === NO_PROFILE_ID

/**
 * Whether a chat with this profile gets the app's own tools (the browser, test results, artifacts, settings): every
 * profile does, "No profile" none.
 */
export const hasAppTools = (profile: Pick<AgentProfile, 'id'>) => !isNoProfile(profile)
