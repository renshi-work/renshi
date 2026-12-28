import type { ServerSession, WriteRequest } from '@renshi/app-sdk'
import type { ProviderId } from '../../../shared/core/agents'
import type { SkillSettings, StoredSkills } from '../../skills/shared'
import type { Project, ProjectSettings } from '../../../shared/core/projects'
import { appHolder, appKey, settingValues, type AppAction, type AppsEvents, type AppSource, type AppsSettingsPart, type WriteOutcome } from '../shared'
import { dataChanged } from './data/data'
import type { SessionFolders } from './files/app-files'
import type { AppHostSession } from './server/app-jobs'
import { setOwnPorts } from './server/fetch'
import { setServerAllowed, setServerHolders, setServerLists, setServerSettings } from './server/server'

/**
 * What the apps feature needs from the app, app-wide: given once at startup by core (`configureApps` in
 * src/main/index.ts). What a chat gives its apps' tools and connectors is `ChatAppsHost` (./connector/chat-apps.ts).
 */
export interface AppsHost {
  /** The settings now (the apps read their part, and the Playwright config each project chose before Testing: its start). */
  settings(): AppsSettingsPart & { projects?: Record<string, Pick<ProjectSettings, 'testConfig'>> }
  /** Changes them through core's `applySettingsAction` (the rules are ./settings.ts). */
  apply(action: AppAction): void
  /** The environment an agent runs with outside any project (Settings → Variables included). */
  agentEnv(): Record<string, string>
  /** The user's secret variables (global, projects, environments): none of their values may leave inside an app's files. */
  secretVariables(): { key: string; value: string }[]
  /** The keychain store of the apps' keys (`app-secrets.json`), keyed `<holder id>:<name>`. */
  secrets: AppSecrets
  /** Renshi's projects, for an app's server.ts. */
  projects(): Project[]
  /** Renshi's sessions, for an app's server.ts. */
  sessions(): ServerSession[]
  /**
   * One session, for an app with `"session": true`; undefined once it is gone. `'draft'` before its first message: its
   * place may still change and it has no files folder, so an app gets no session from it yet.
   */
  session(id: string): AppHostSession | 'draft' | undefined
  /** A session's folder artifact, by ids. */
  artifactFolder(sessionId: string, artifactId: string): string
  /** The ids of a session's folder artifacts (an app being built is one); none for a session that is not there. */
  folderArtifacts(sessionId: string): string[]
  /** The user's own skills and the ChatGPT account's: one may replace an app's, or have the folder an app's would take. */
  skills(): Pick<StoredSkills, 'skills'> & Partial<Pick<SkillSettings, 'chatgptSkills'>>
  /** A folder copied into a session's artifacts; the new artifact's id. */
  importArtifact(sessionId: string, from: string, name: string, title: string): string
  /** A session's context folder, which its agents read. */
  contextFolder(sessionId: string): string
  /**
   * A session's own folder and its files folder (`make`: created when it is not there yet); undefined for a session that
   * is gone, or not made yet.
   */
  sessionFolders(sessionId: string, make?: boolean): SessionFolders | undefined
  /** Shows a file or folder in the file manager. */
  showInFolder(path: string): void
  /** An app's database changed: its pages on screen read it again (the contract's `data` event). */
  dataChanged(key: string): void
  /** The Marketplace changed (the contract's `changed` event). */
  changed(): void
  /** The agent opens pages of installed apps in its session's workspace (the contract's `openPages` event). */
  openPages(request: AppsEvents['openPages']): void
  /** An agent's call through a connector ended (the contract's `connectorUsed` event). */
  connectorUsed(call: AppsEvents['connectorUsed']): void
  /** check_app shows a preview at a width or in a theme, then gives it back (the contract's `previewLook` event). */
  previewLook(change: AppsEvents['previewLook']): void
  /** Renshi's own loopback ports now (its MCP tool server, the agent's browser bridge): no app code may reach them. */
  ownPorts(): number[]
  /**
   * An error of a program on this computer as people may read it: addresses cut to their host, `known` values and what
   * looks like a key hidden, files without their folders (the chat's MCP servers' rule). Nothing when it cannot be cleaned.
   */
  cleanError(text: string | undefined, known?: string[]): string | undefined
  /** A picture of part of the app window (CSS px), for check_app; undefined when there is no window. */
  capture(rect: { x: number; y: number; width: number; height: number }): Promise<Buffer | undefined>
  /**
   * A page's writing help (SDK 1.6, `page-write.ts`): the agents' `writeText` (apps never import the agents). `provider`:
   * the app's `renshi.writingAgent`; `source`: the app's name, the fences' source. Never throws.
   */
  write(request: WriteRequest, options: { provider?: ProviderId; source: string; signal: AbortSignal; onText(html: string): void }): Promise<WriteOutcome>
  /** The answer so far of a page's write (the contract's `writeText` event). */
  writeText(event: AppsEvents['writeText']): void
}

export interface AppSecrets {
  get(id: string): string | undefined
  set(id: string, secret: string | null): void
  ids(): string[]
  /** Keeps only the ids `keep` says yes to. */
  prune(keep: (id: string) => boolean): void
}

let host: AppsHost | null = null

/** Gives the feature its host (once, before any app runs). */
export function configureApps(next: AppsHost) {
  host = next
  setServerLists(() => next.sessions(), () => next.projects())
  setServerSettings((source) => settingValues(next.settings(), source))
  // SDK 1.6: whose accounts server.ts's `accounts()` lists.
  setServerHolders((source) => appHolder(next.settings(), source))
  setOwnPorts(() => next.ownPorts())
  // A preview's Allow (check_app's question), an installation's carried from it: their server.ts runs with all of Node.
  setServerAllowed((source) => {
    const settings = next.settings()
    if (source.kind === 'artifact') return settings.appPreviews?.[appKey(source)]?.allowed === true
    return settings.apps.find((a) => a.id === source.installationId)?.system === true
  })
}

export function appsHost(): AppsHost {
  if (!host) throw new Error('The apps feature has no host yet: call configureApps first.')
  return host
}

/** One of Renshi's projects, by its path. */
export const knownProject = (path: string): Project | undefined => appsHost().projects().find((p) => p.path === path)
/** Tells an app's pages when what just ran changed its database (in its data folder, `data`). */
export function noteData(source: AppSource, data: string, always = false) {
  if (dataChanged(data) || always) appsHost().dataChanged(appKey(source))
}

/** The apps' settings now. */
export const getSettings = () => appsHost().settings()
/** An agent's environment outside any project. */
export const agentEnv = () => appsHost().agentEnv()
/** One `app.*` settings action, through core's rules. */
export const applySettingsAction = (action: AppAction) => appsHost().apply(action)
