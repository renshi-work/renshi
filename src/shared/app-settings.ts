/**
 * Settings and the actions that change them: composed from the core's and the features' settings.
 * A composition file: features never import it.
 */
import type { AgentAction, AgentConnection, AgentDefaults, LoadoutModel } from '../features/agents/shared'
import type { AppAction, AppInstallation, AppPreviewState, AppRepository } from '../features/apps/shared'
import type { Bookmark, BookmarkOwner, BrowserIdentity, ChromeImportRecord, IdentityExtension, IdentityPageSettings, LinksOpenIn, SiteView } from '../features/browsers/shared'
import type { AppSkill, SkillAction } from '../features/skills/shared'
import type { PermissionMode, ProviderId, ToolId } from './core/agents'
import type { AgentProfile } from './core/profiles'
import type { EnvVar, ProjectEnvironment, ProjectSettings, ProjectTextField, VariableScope } from './core/projects'
import type { NotificationSettings, NotificationSettingsAction, NotificationSound } from '../features/notifications/shared'
import type { TracingSettings, TracingSettingsAction } from '../features/tracing/shared'
import type { DictationSettings, DictationSettingsAction } from '../features/dictation/shared'

export type Theme = 'dark' | 'light' | 'system'

export type BranchPrefix = 'github' | 'custom' | 'none'

export type { NotificationSound }

export interface Settings {
  // General
  /** Which key sends a chat message; the other one inserts a new line. */
  sendWith: 'enter' | 'mod-enter'
  /** System notification when a session you are not looking at finishes. */
  notifyOnFinish: boolean
  /** System notification when a session you are not looking at needs approval. */
  notifyOnApproval: boolean
  /** A sound too, for each. */
  soundOnFinish: boolean
  soundOnApproval: boolean
  /** The one sound of every notification, sessions' and apps'. */
  notificationSound: NotificationSound
  /** Renshi starts, without its window, when the user logs in (main's shell/login-item.ts). */
  openAtLogin: boolean
  /** Windows and Linux: while a routine has a run to come, closing the window leaves Renshi in the system tray. macOS always stays. */
  keepRunning: boolean
  /** Keep the computer from sleeping while an agent is running. */
  keepAwake: boolean
  /** Show tool calls expanded in the chat instead of collapsed. */
  expandToolCalls: boolean
  /**
   * What the user asked to be called (onboarding, Settings → General): their name for the agent (the
   * briefing) and in Renshi's crash reports and usage data (main/telemetry/index.ts).
   */
  userName?: string
  /**
   * Where the Renshi team may reply to feedback (Send feedback, Settings → General). Sent only with feedback, never
   * set on Sentry's user, so crash reports don't carry it.
   */
  feedbackEmail?: string
  // Appearance
  theme: Theme
  // New sessions
  defaultProvider: ProviderId
  defaultPermissionMode: PermissionMode
  /**
   * Set once Auto became the default: a file saved before it has its "Ask first" moved to Auto once, and a later
   * "Ask first" is the user's choice, kept.
   */
  autoPermissionDefault?: true
  agents: Record<ProviderId, AgentDefaults>
  /**
   * Up to LOADOUT_SIZE models, offered first by the model pickers. The first one is the default
   * for new sessions; `defaultProvider` and `agents` follow it (`loadoutPatch`).
   */
  loadout: LoadoutModel[]
  // Agents
  /** Executable overrides (agents and git); when unset the tool is found on the PATH (`toolPath` in main/platform.ts). */
  executables: Partial<Record<ToolId, string>>
  /** How each agent signs in: its CLI's own login, an API key, a cloud provider or a gateway. */
  connections: Record<ProviderId, AgentConnection>
  // Environment
  /** Passed to every agent process. */
  env: EnvVar[]
  /** App-managed skills, each for every project or a chosen few. The built-in ones are features/skills BUILTIN_SKILLS. */
  skills: AppSkill[]
  /** Ids of the skills (built-in or the user's) switched off. */
  disabledSkills: string[]
  /** The user's agent profiles (a new install starts with STARTER_PROFILES). */
  profiles: AgentProfile[]
  /**
   * Ids of the starter agents this settings file was already given, so a starter added in a later version reaches
   * existing installs once and one the user deleted does not come back.
   */
  starterProfiles?: string[]
  /** AgentProfile id (or 'none') new chats use in a project none was used in yet, and when a chat's profile was deleted. */
  defaultProfile: string
  /** Keyed by project folder. */
  projects: Record<string, ProjectSettings>
  // Git
  /** What goes before the "/" in new branch names. */
  branchPrefix: BranchPrefix
  customBranchPrefix: string
  /** Rename a session's generated branch after its title once the first message is sent. */
  renameBranches: boolean
  /** Delete the local branch along with the worktree when a session is deleted. */
  deleteBranches: boolean
  /** Where session worktrees go. Empty: ~/renshi/workspaces. */
  workspacesDir: string
  /** Where cloned repositories go. Empty: ~/renshi/repos. */
  reposDir: string
  /** Id of the app "Open in" used last (an `OpenInApp` id). Empty: the first installed editor. */
  openInApp: string
  // Apps
  /** Installed apps (features/apps), each with its views. */
  apps: AppInstallation[]
  /** What each app's notifications do, and the saved views of the Notifications screen. */
  notifications: NotificationSettings
  /** Apps' previews in sessions, before their first installation: their own keys and servers (`AppPreviewState`). */
  appPreviews?: Record<string, AppPreviewState>
  /** Included apps marked preinstalled that were installed, or left out, once (features/apps): none comes back by itself. */
  preinstalledApps?: string[]
  /** The Git repositories apps are shared from. */
  appRepositories: AppRepository[]
  /** The order the user dragged the views into (view ids, every place); views not in it follow, by installation. */
  viewOrder: string[]
  // Browser
  /**
   * Named sets of sign-ins kept on this computer ("Admin", "Customer"), app-wide: signed in once, shared by every project
   * that uses one (`ProjectSettings.browserIdentities`). The sign-ins themselves live in the browser partition
   * (`persist:renshi-identity-<id>`), never in settings.
   */
  browserIdentities: BrowserIdentity[]
  /** The bookmarks of every Private browser, in every project (an identity keeps its own: BrowserIdentity.bookmarks). */
  privateBookmarks?: Bookmark[]
  /** Show a browser's bookmarks in a bar under its toolbar (it never shows while there are none). */
  bookmarksBar: boolean
  /** Where the links of the chats open. */
  linksOpenIn: LinksOpenIn
  /** The first-launch onboarding was finished (or skipped by having a project already). */
  onboarded?: boolean
  // Tracing
  /** Where the user's own traces go and from which projects (features/tracing); keys are in the keychain. */
  tracing: TracingSettings
  // Voice
  /** Dictation into the message box: the engine, its language, the shortcut's mode, the microphone (features/dictation). */
  dictation: DictationSettings
}

/**
 * One change to the settings, applied in main by `applySettingsAction` (src/main/settings/actions.ts),
 * whoever asks: a Settings screen (IPC `settings:apply`) or the agent's `settings` tools. Each
 * action validates its input and keeps related settings consistent (a deleted skill's project
 * values go with it, the loadout's first model sets the default agent…).
 */
export type SettingsAction =
  /** A simple setting from the list in src/main/settings/preferences.ts (an object value is merged). */
  | { type: 'preference'; key: keyof Settings; value: unknown }
  | AgentAction
  | SkillAction
  | NotificationSettingsAction
  | TracingSettingsAction
  | DictationSettingsAction
  | AppAction
  | { type: 'environment.save'; project: string; environment: Pick<ProjectEnvironment, 'id'> & Partial<Pick<ProjectEnvironment, 'name' | 'url' | 'branch'>>; makeDefault?: boolean }
  | { type: 'environment.remove'; project: string; id: string }
  | { type: 'sign-in.save'; project: string; environment: string; address: string; username: string; password: string }
  /**
   * The Settings screen's edit of one sign-in row, by id (an unknown id adds it): empty fields are a draft; `declare`
   * declares a free `HTTP_USERNAME` / `HTTP_PASSWORD` in the environment and uses it for that field.
   */
  | {
      type: 'sign-in.edit'
      project: string
      environment: string
      id: string
      address?: string
      username?: string
      password?: string
      declare?: 'username' | 'password'
    }
  /** By the site's `address` (the agent) or the row's `id` (the screen). */
  | { type: 'sign-in.remove'; project: string; environment: string; address?: string; id?: string }
  | {
      type: 'variable.declare'
      project: string
      scope: VariableScope
      /** `secret` left out: a name the project has keeps its own, a new one is secret. */
      variable: { key: string; description: string; secret?: boolean; declaredBy?: 'agent' }
      /** A value at that scope too (the screens' "Add variable"; never the agent's). */
      value?: string
    }
  /** A value at one scope ('' keeps the name there, without a value); a new name gets the name's description and secrecy. */
  | { type: 'variable.set'; project: string; scope: VariableScope; key: string; value: string }
  /** Renames (in `project`) and describes a name; `everyProject`: the description and secrecy reach every project's entries. */
  | { type: 'variable.edit'; project: string; key: string; rename?: string; description?: string; secret?: boolean; everyProject?: boolean }
  /** Takes the variable off one scope (a wider value shows through again). */
  | { type: 'variable.remove'; project: string; scope: VariableScope; key: string }
  /** Takes the variable off every scope of the project; `keepGlobal`: the value every project shares stays. */
  | { type: 'variable.delete'; project: string; key: string; keepGlobal?: boolean }
  /** `.env` values saved at one scope; new names get the secrecy given (secret by default). */
  | { type: 'variable.import'; project: string; scope: VariableScope; variables: { key: string; value: string; secret?: boolean }[] }
  | { type: 'project.fields'; project: string; fields: Partial<Pick<ProjectSettings, ProjectTextField>> }
  /** New sessions of the project start in a separate copy (true) or in the project folder (false). */
  | { type: 'project.worktrees'; project: string; separateCopy: boolean }
  /** The project's avatar: `letters` up to two (no spaces), `color` 1–8; '' or 0 goes back to the automatic one, an absent key keeps it. */
  | { type: 'project.avatar'; project: string; letters?: string; color?: number }
  /** Keeps the project at the top of the sidebar's project menu. */
  | { type: 'project.pin'; project: string; pinned: boolean }
  | { type: 'project.forget'; project: string }
  /** What the user asked to be called (trimmed; empty forgets it). */
  | { type: 'user.name'; name: string }
  /** Where the Renshi team replies to feedback (trimmed; empty forgets it). */
  | { type: 'feedback.email'; email: string }
  /** The first-launch onboarding is done. */
  | { type: 'onboarded' }
  /** A tool's executable: an absolute path, or '' for the one found on the PATH. */
  | { type: 'executable'; tool: ToolId; path: string }
  | { type: 'profile.save'; profile: AgentProfile }
  | { type: 'profile.delete'; id: string }
  | { type: 'profile.default'; id: string }
  /** A new identity named `name` (or the existing one of that name), given to `project` and described when given. */
  | { type: 'identity.create'; name: string; project?: string; description?: string }
  | { type: 'identity.rename'; id: string; name: string }
  /** What its pages get: language, time zone, light or dark (null or absent key: unchanged; '' : the computer's). */
  | { type: 'identity.configure'; id: string; settings: { [K in keyof IdentityPageSettings]?: IdentityPageSettings[K] | '' } }
  /** Removes it from the app and every project (its browsers and stored sign-ins are dropped by main). */
  | { type: 'identity.delete'; id: string }
  | { type: 'identity.used'; id: string }
  /** Gives an existing identity to `project` (it goes last). */
  | { type: 'identity.use'; project: string; id: string }
  | { type: 'identity.remove'; project: string; id: string }
  /** What the identity is, read by the agent in every project that has it ('' removes it). */
  | { type: 'identity.describe'; id: string; description: string }
  /** Where the links of the chats open (the user's alone: it decides which sign-ins a link meets). */
  | { type: 'links.open-in'; to: LinksOpenIn }
  /** Adds a bookmark (no `id`, or an unknown one) or updates the fields given; the agent's tool finds one by `name`. */
  | { type: 'bookmark.set'; owner: BookmarkOwner; bookmark: Partial<Bookmark> & { url?: string } }
  | { type: 'bookmark.remove'; owner: BookmarkOwner; id: string }
  /** Moves a bookmark before or after another (the bar's drag). */
  | { type: 'bookmark.move'; owner: BookmarkOwner; id: string; target: string; side: 'before' | 'after' }
  /** The user's switches on an identity's extension: turned off, pinned, "Agents can use it" (an absent key: unchanged). */
  | { type: 'extension.set'; identity: string; id: string; change: { off?: boolean; pinned?: boolean; agents?: boolean } }
  /** Main only (the installer, `MAIN_ONLY_EXTENSION_ACTIONS`): an extension added to the identity, or its record replaced. */
  | { type: 'extension.save'; identity: string; extension: IdentityExtension }
  /** Main only: an extension taken off the identity (its files and storage are main's to delete). */
  | { type: 'extension.remove'; identity: string; id: string }
  /** Main only (`MAIN_ONLY_EXTENSION_ACTIONS`): what an import from Chrome brought over, as it ended (`BrowserIdentity.fromChrome`). */
  | { type: 'identity.imported'; id: string; record: ChromeImportRecord }
  /** Main only (`MAIN_ONLY_EXTENSION_ACTIONS`): Import from Chrome's bookmarks added to the identity's (never one removed; an address already there skipped). */
  | { type: 'bookmark.import'; identity: string; bookmarks: { name: string; url: string; description?: string }[] }
  /**
   * "Add as a view": the page on an identity becomes a view of the project, last (the user's alone). Its address is
   * checked like a bookmark's; a view of that page already there stays as it is. `id`: Undo of Remove view puts it back.
   */
  | { type: 'siteView.add'; project: string; view: Omit<SiteView, 'id'> & { id?: string }; index?: number }
  | { type: 'siteView.rename'; project: string; id: string; name: string }
  | { type: 'siteView.remove'; project: string; id: string }

/** Files and folders the settings screen can open with the OS. */
export type OpenTarget = 'settings-file' | 'data-folder' | 'claude-config' | 'codex-config' | 'copilot-config'
