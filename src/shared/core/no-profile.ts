import type { AgentProfile } from './profiles'

/** "No profile": the CLI runs with nothing from a profile (a leaf, so the agents feature and the tools gating can read it). */
export const NO_PROFILE_ID = 'none'

export const isNoProfile = (profile: Pick<AgentProfile, 'id'>) => profile.id === NO_PROFILE_ID
