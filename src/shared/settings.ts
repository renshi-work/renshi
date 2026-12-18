import { DEFAULT_AGENTS, DEFAULT_CONNECTIONS, LEGACY_LOADOUT } from '../features/agents/shared'
import { DEFAULT_TRACING } from '../features/tracing/shared'
import type { Settings } from './app-settings'
import { QA_PROFILE_ID, STARTER_PROFILES, withLegacyTools } from './profiles'

export const DEFAULT_SETTINGS: Settings = {
  sendWith: 'enter',
  notifyOnFinish: true,
  notifyOnApproval: true,
  soundOnFinish: false,
  soundOnApproval: false,
  notificationSound: 'Glass',
  keepAwake: true,
  expandToolCalls: false,
  theme: 'dark',
  defaultProvider: 'claude',
  defaultPermissionMode: 'auto',
  autoPermissionDefault: true,
  agents: structuredClone(DEFAULT_AGENTS),
  loadout: LEGACY_LOADOUT.map((provider) => ({ provider, ...DEFAULT_AGENTS[provider], fast: false })),
  executables: {},
  connections: structuredClone(DEFAULT_CONNECTIONS),
  env: [],
  skills: [],
  disabledSkills: [],
  profiles: structuredClone(STARTER_PROFILES).map(withLegacyTools),
  starterProfiles: STARTER_PROFILES.map((p) => p.id),
  defaultProfile: QA_PROFILE_ID,
  projects: {},
  branchPrefix: 'github',
  customBranchPrefix: '',
  renameBranches: true,
  deleteBranches: false,
  workspacesDir: '',
  reposDir: '',
  openInApp: '',
  apps: [],
  appRepositories: [],
  notifications: { apps: {}, views: [] },
  viewOrder: [],
  browserIdentities: [],
  bookmarksBar: true,
  tracing: structuredClone(DEFAULT_TRACING)
}
