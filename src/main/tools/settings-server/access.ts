import type { AgentConnection } from '../../../features/agents/shared'
import type { AppInstallation } from '../../../features/apps/shared'
import type { AppSkill } from '../../../features/skills/shared'
import type { Bookmark, BrowserIdentity, IdentityExtension, ProjectBrowserIdentity } from '../../../features/browsers/shared'
import type { ProjectEnvironment, ProjectSettings } from '../../../shared/core/projects'
import type { Settings } from '../../../shared/app-settings'
import type { NotificationSettings } from '../../../features/notifications/shared'
import { SKILL_TOOLS } from '../../../features/skills/main'
import { AGENT_TOOLS } from '../../../features/agents/main'
import { APP_SETTING_TOOLS } from '../../../features/apps/main'
import type { PreferenceKey } from '../../settings'

/**
 * How the agent edits every setting. Each field of `Settings` (and of the objects inside it) has
 * to be listed here: adding a setting without deciding this fails `pnpm typecheck`.
 *
 * - `'change_setting'`: a simple value, edited by the generic tool. It needs its entry in
 *   src/main/settings/preferences.ts (checked below), and that is all.
 * - `{ tools }`: the tools that edit it (they must exist: `SettingsToolName`).
 * - `{ userOnly }`: only the user changes it in Settings; the agent can read it and link to it.
 *   Anything that would widen the agent's own powers or send keys elsewhere belongs here.
 * - `{ internal }`: app state, not something a user sets.
 */
export type AgentAccess = 'change_setting' | { tools: readonly SettingsToolName[] } | { userOnly: string } | { internal: string }

/** Every tool of the agent's `settings` server. */
export const SETTINGS_TOOLS = [
  // App-wide
  'get_settings',
  'change_setting',
  'set_app_notifications',
  'set_view_order',
  // The settings apps declare (features/apps)
  ...APP_SETTING_TOOLS,
  // Default models and agent connections (features/agents)
  ...AGENT_TOOLS,
  // Skills (features/skills)
  ...SKILL_TOOLS,
  // This session's project
  'get_project_settings',
  'set_environment',
  'remove_environment',
  'declare_variable',
  'set_http_sign_in',
  'remove_http_sign_in',
  'set_setup_script',
  'run_setup_script',
  'set_run_command',
  'set_project_instructions',
  'set_app_repository',
  'set_project_avatar',
  'set_project_pinned',
  'set_new_session_folder',
  'set_browser_identity',
  'set_browser_identity_pages',
  'rename_browser_identity',
  'set_bookmark',
  'remove_bookmark'
] as const

export type SettingsToolName = (typeof SETTINGS_TOOLS)[number]

const tools = (...names: SettingsToolName[]) => ({ tools: names })

const APP_TOOL_RULES = { userOnly: 'What agents may do with an app’s tools: an agent never widens its own permissions.' } as const

export const SETTINGS_ACCESS = {
  // General
  sendWith: 'change_setting',
  notifyOnFinish: 'change_setting',
  notifyOnApproval: 'change_setting',
  soundOnFinish: 'change_setting',
  soundOnApproval: 'change_setting',
  notificationSound: 'change_setting',
  openAtLogin: 'change_setting',
  keepRunning: 'change_setting',
  keepAwake: 'change_setting',
  expandToolCalls: 'change_setting',
  feedbackEmail: { userOnly: 'The user’s email identifies them to the Renshi team in the feedback they send; only they give it.' },
  userName: { userOnly: 'The user’s name identifies them in Renshi’s crash reports and usage data.' },
  // Appearance
  theme: 'change_setting',
  // Default models
  defaultProvider: tools('set_default_models'),
  defaultPermissionMode: { userOnly: 'How much agents may do without asking: an agent never widens its own permissions.' },
  agents: tools('set_default_models'),
  loadout: tools('set_default_models'),
  // Agents
  executables: { userOnly: 'Which program runs as the agent or as git: changing it could run any program.' },
  connections: tools('set_agent_connection'),
  // Variables, skills, projects
  env: tools('declare_variable'),
  skills: tools('create_skill', 'edit_skill'),
  disabledSkills: tools('set_skill_enabled'),
  /** Field by field: PROJECT_ACCESS. */
  projects: tools('set_environment', 'declare_variable', 'set_setup_script', 'set_project_instructions'),
  // Git
  branchPrefix: 'change_setting',
  customBranchPrefix: 'change_setting',
  renameBranches: 'change_setting',
  deleteBranches: 'change_setting',
  workspacesDir: 'change_setting',
  reposDir: 'change_setting',
  openInApp: 'change_setting',
  // Apps
  /** Field by field: APP_INSTALLATION_ACCESS. */
  apps: { userOnly: 'Only the user installs apps and places their views; the agent builds and previews them.' },
  appRepositories: { userOnly: 'Where apps come from is the user’s choice: their code runs on this computer.' },
  /** Field by field: NOTIFICATION_ACCESS. */
  notifications: tools('set_app_notifications'),
  appPreviews: { internal: "Apps' previews' own keys and servers, until their first Install." },
  viewOrder: tools('set_view_order'),
  preinstalledApps: { internal: 'The included apps Renshi installed, or left out, once.' },
  // Browser
  /** Field by field: IDENTITY_ACCESS. Creating one by name and renaming one are asked as app-wide changes; clear and delete are the user's. */
  browserIdentities: tools('set_browser_identity'),
  /** Field by field: BOOKMARK_ACCESS. */
  privateBookmarks: tools('set_bookmark', 'remove_bookmark'),
  bookmarksBar: 'change_setting',
  linksOpenIn: { userOnly: 'It decides which sign-ins the pages behind the chats’ links meet.' },
  // Profiles
  profiles: { userOnly: 'A profile’s instructions decide what chats’ agents do: an agent never rewrites its own. An edit reaches new chats only: a chat keeps the profile it started with.' },
  defaultProfile: { userOnly: 'Which profile new chats start with ("No profile" has none of the app’s tools): an agent never widens its own powers.' },
  autoPermissionDefault: { internal: 'Whether this settings file had its Ask first default moved to Auto once.' },
  starterProfiles: { internal: 'The starter profiles this settings file was given once.' },
  onboarded: { internal: 'Whether the first-launch onboarding was done.' },
  // Tracing
  tracing: { userOnly: 'An address the conversations are sent to, with the user’s own keys: only they set it, in Settings → Tracing.' },
  // Voice
  dictation: { userOnly: 'The user’s microphone and how they dictate: only they set it, in Settings → Voice.' }
} as const satisfies Record<keyof Settings, AgentAccess>

/** Each project's settings (`Settings.projects`). */
export const PROJECT_ACCESS = {
  environments: tools('set_environment', 'remove_environment'),
  defaultEnvironment: tools('set_environment'),
  appRepository: tools('set_app_repository'),
  instructions: tools('set_project_instructions'),
  env: tools('declare_variable'),
  worktrees: tools('set_new_session_folder'),
  startUrl: { internal: 'Deprecated: moved into the default environment on load.' },
  baseBranch: { internal: 'Deprecated: moved into the default environment on load.' },
  setupScript: tools('set_setup_script', 'run_setup_script'),
  runScript: tools('set_run_command'),
  testConfig: { internal: 'Before the Testing app: the Playwright config chosen in Project settings, now only the start of its setting `config`.' },
  skillValues: tools('set_skill_values'),
  /** Field by field: PROJECT_IDENTITY_ACCESS. */
  browserIdentities: tools('set_browser_identity'),
  siteViews: { userOnly: 'The user’s own shortcuts to sites, opened on an identity: tools for the agent can come later.' },
  avatar: tools('set_project_avatar'),
  pinned: tools('set_project_pinned'),
  traced: { userOnly: 'Whether the project’s conversations are sent to the user’s tracing tool: only they decide, in Settings → Tracing.' }
} as const satisfies Record<keyof ProjectSettings, AgentAccess>

const INSTALLED = { userOnly: 'Only the user installs apps and places their views; the agent builds and previews them.' } as const
const APP_KEYS = { userOnly: 'An app’s keys are entered by the user, and main alone decides where they go.' } as const

/** An installed app (`Settings.apps`): only the settings it declares itself are the agent's to change. */
export const APP_INSTALLATION_ACCESS = {
  id: { internal: 'Generated.' },
  app: { internal: 'Which app it is.' },
  name: INSTALLED,
  slug: { internal: 'Its short name, fixed at install.' },
  createdAt: { internal: 'Set when it is installed.' },
  updatedAt: { internal: 'Set when its app is updated.' },
  builtIn: { internal: 'The artifact it was made from.' },
  keys: APP_KEYS,
  keyValues: APP_KEYS,
  keyChecks: { internal: 'What the app said of its keys.' },
  keyHosts: APP_KEYS,
  accounts: APP_KEYS,
  views: INSTALLED,
  settings: tools('set_app_setting'),
  connector: APP_TOOL_RULES,
  connectors: APP_TOOL_RULES,
  skillsSince: { internal: 'When its skills first came.' },
  system: { userOnly: 'Whether an app’s code may run programs: only the user allows it.' }
} as const satisfies Record<keyof AppInstallation, AgentAccess>

/** What apps' notifications do (`Settings.notifications`). */
export const NOTIFICATION_ACCESS = {
  apps: tools('set_app_notifications'),
  views: { userOnly: 'The saved views of the Notifications screen filter by the kinds the running apps declare, which these tools cannot see.' }
} as const satisfies Record<keyof NotificationSettings, AgentAccess>

export const BOOKMARK_ACCESS = {
  id: { internal: 'Generated.' },
  name: tools('set_bookmark'),
  url: tools('set_bookmark'),
  description: tools('set_bookmark')
} as const satisfies Record<keyof Bookmark, AgentAccess>

export const IDENTITY_ACCESS = {
  id: { internal: 'Generated.' },
  name: tools('rename_browser_identity'),
  createdAt: { internal: 'Set when it is created.' },
  lastUsedAt: { internal: 'Set when a browser opens on it.' },
  language: tools('set_browser_identity_pages'),
  timeZone: tools('set_browser_identity_pages'),
  colorScheme: tools('set_browser_identity_pages'),
  /** Field by field: BOOKMARK_ACCESS. */
  bookmarks: tools('set_bookmark', 'remove_bookmark'),
  description: tools('set_browser_identity'),
  /** Field by field: EXTENSION_ACCESS. */
  extensions: {
    userOnly:
      'Extensions run in every browser on the identity and read its pages; which ones an agent meets widens its powers. An agent may only ask (request_browser_extension); the user answers.'
  },
  fromChrome: { internal: 'What the last import from Chrome brought over: written by Renshi as it ends.' }
} as const satisfies Record<keyof BrowserIdentity, AgentAccess>

const EXTENSION_CHOICE = { userOnly: 'What an extension may do in the identity’s browsers is the user’s choice: an agent never widens its own powers.' } as const

/**
 * An identity's extension (`BrowserIdentity.extensions`): the user's alone. An agent can ask to add one or to use one
 * (`request_browser_extension`, a question only the user answers in the chat), never pin, turn off, remove or let agents use one.
 */
export const EXTENSION_ACCESS = {
  id: { internal: 'Chrome’s id of the extension.' },
  name: { internal: 'From its manifest.' },
  version: { internal: 'From its manifest; updates are Renshi’s.' },
  source: EXTENSION_CHOICE,
  addedAt: { internal: 'Set when it is added.' },
  off: EXTENSION_CHOICE,
  pinned: EXTENSION_CHOICE,
  agents: { userOnly: 'Whether agents meet the extension in the browsers they control (a password manager fills their logins): an agent never widens its own powers.' },
  granted: { internal: 'The access the user agreed to when adding it.' },
  pendingUpdate: { internal: 'An update waiting for the user’s review.' }
} as const satisfies Record<keyof IdentityExtension, AgentAccess>

/** Giving an identity to a project is always asked (`set_browser_identity`): it lets the agent open it without asking. */
export const PROJECT_IDENTITY_ACCESS = {
  identity: tools('set_browser_identity')
} as const satisfies Record<keyof ProjectBrowserIdentity, AgentAccess>

export const ENVIRONMENT_ACCESS = {
  id: { internal: 'Generated.' },
  name: tools('set_environment'),
  url: tools('set_environment'),
  branch: tools('set_environment'),
  env: tools('declare_variable'),
  httpSignIns: tools('set_http_sign_in', 'remove_http_sign_in')
} as const satisfies Record<keyof ProjectEnvironment, AgentAccess>

export const SKILL_ACCESS = {
  id: { internal: 'Generated.' },
  name: tools('create_skill', 'edit_skill'),
  description: tools('create_skill', 'edit_skill'),
  body: tools('create_skill', 'edit_skill'),
  projects: tools('create_skill', 'edit_skill'),
  parameters: tools('create_skill', 'edit_skill'),
  builtin: { internal: 'Set on the skills shipped with the app.' },
  app: { internal: 'Set on the skills an app brings.' },
  chatgpt: { internal: 'Set on the skills read from the ChatGPT account.' },
  files: { internal: 'Files a built-in skill or an app’s brings; edit_skill keeps them in your copy.' }
} as const satisfies Record<keyof AppSkill, AgentAccess>

export const AGENT_CONNECTION_ACCESS = {
  method: tools('set_agent_connection'),
  values: tools('set_agent_connection'),
  models: tools('set_agent_models')
} as const satisfies Record<keyof AgentConnection, AgentAccess>

// The settings marked 'change_setting' are exactly the ones preferences.ts describes.
type MarkedSimple = { [K in keyof typeof SETTINGS_ACCESS]: (typeof SETTINGS_ACCESS)[K] extends 'change_setting' ? K : never }[keyof typeof SETTINGS_ACCESS]
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
const _preferencesMatchAccess: Same<MarkedSimple, PreferenceKey> = true
void _preferencesMatchAccess
