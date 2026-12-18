/**
 * The apps feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */
import type { WriteErrorCode } from '@renshi/app-sdk'
import type { ChatId } from '../../../shared/core/ids'
import type { ProviderId } from '../../../shared/core/agents'
import type { NotificationAlerts, NotificationSettings } from '../../notifications/shared'
import type { AppSettingValue, AppSettingValues } from './setting-values'
import type { AppConnectors, AppConnectorState, AppItemData, AppItemOrigin, AppKeyCheck, AppPreviewState, AppRepository, ConnectorAccess, ConnectorUse } from './apps'

/** An app's item a session is on. */
export interface SessionAppItem {
  /** The running apps it belongs to (`appKey`): the one it came from, and for a preview the installation made from it. */
  from: string[]
  key: string
}

/**
 * An item an app handed to a chat (dropped from its page, "Attach to chat", Start session): its content as
 * the app had it then, going out with one message like an UploadRef. Never listed in a tab.
 */
export interface AppItem extends AppItemOrigin {
  kind: 'app-item'
  id: string
  /** Holds item.json, the same data. */
  dir: string
  createdAt: number
  /** Went out with a message (`Attachables.markSent`): kept from then on (see `Attachables.sweepDetached`). */
  sent?: true
  /** The chat it was attached in. */
  capturedIn?: ChatId
  /** The running app it came from (`appKey`). Unset on items from before it was kept: their installation tells. */
  source?: string
  /** The session was started on it: its app knows already (`tellAppOfSession`). */
  started?: true
  /** `files` and `image` are the copies, relative to `dir` (main/files/item-files.ts). */
  item: AppItemData
  /** The files that could not come, one line each: its name, then why. */
  leftOut?: string[]
}

/** One named copy of an app (./apps.ts): its own keys, database and views. */
export interface AppInstallation {
  id: string
  /** The app it runs: `publisher/name` (`vqa/linear`, `you/linear-tickets`). */
  app: string
  /** "Linear", "Linear · Acme": shown only where there are several installations of the app. */
  name: string
  /**
   * Its short name, fixed at install (`slugOfName`): its servers and skills are called after it
   * (`release_desk_testrail`, `testing:set-up`), whatever it is renamed to. Read with `installationSlug`.
   */
  slug?: string
  createdAt: number
  /** When each skill it brings first came, by name: of two skills the agents would mix up, the first keeps its name. */
  skillsSince?: Record<string, number>
  /** The folder artifact the app was installed from: "Edit with the agent" goes back there. */
  builtIn?: { sessionId: string; artifactId: string }
  /** When its app's files were last installed or updated: the places showing it compile it again. */
  updatedAt?: number
  /** The names of its keys (the secret ones are in the keychain, never here). */
  keys?: string[]
  /** The plain ones' values: its site, an email. */
  keyValues?: Record<string, string>
  /** What the app's own check last said about each key (at install, on Change, at launch); none without a check. */
  keyChecks?: Record<string, AppKeyCheck>
  /** Where each secret key may go (`AppKeyDef.hosts` patterns), frozen by main when the user entered it (`keyHostsOf`). */
  keyHosts?: Record<string, string[]>
  /**
   * The accounts after the first (manifest `accounts`, SDK 1.6: Mail's other mailboxes), each a holder of its own
   * (`<id>~<account>`). The first is the flat keys above, account `1`. Read with `accountsOf` (`./accounts.ts`).
   */
  accounts?: AppAccount[]
  views: AppView[]
  /** Its settings Renshi draws (`AppManifest.fields`): what was chosen, for the app and per project. */
  settings?: AppSettingValues
  /** Its app's MCP servers (manifest `mcp`), by name: the tools listed, the user's choices. Read with `savedConnectors`. */
  connectors?: AppConnectors
  /** The `default` one again, where it was before `connectors`: written for an older Renshi, read only without `connectors`. */
  connector?: AppConnectorState
  /**
   * Its server.ts runs with all of Node: the user allowed its preview that (`AppPreviewState.allowed`), carried by the
   * first Install made from it. Main only, as `renshi.system` it writes into the app's files then.
   */
  system?: true
}

/** An installation's account after the first (`AppInstallation.accounts`): its own set of the manifest's `accounts.keys`. */
export interface AppAccount {
  /** 8 random characters (`newAccountId`), never `1`. */
  id: string
  createdAt: number
  /** As the installation's own fields, for this account's keys. */
  keys?: string[]
  keyValues?: Record<string, string>
  keyChecks?: Record<string, AppKeyCheck>
  keyHosts?: Record<string, string[]>
}

/** What main's writing help gives (`apps.write`, `main/write.ts`): the text written, or why not (SDK 1.6, `WriteErrorCode`). */
export type WriteOutcome = { ok: true; html: string; agent: string } | { ok: false; code: WriteErrorCode; message: string }

/** `apps.addAccount`'s answer: the new account's id once the app's check accepted its keys, else what it refused. */
export type AppAccountResult = { ok: true; account: string } | { ok: false; refused: string[]; lines?: Record<string, string> }

/** Where a view shows: a row in the sidebar (a full-screen page), or a tab of sessions' workspace. */
export type AppPlace = 'sidebar' | 'sessions'

/** A saved page of an installation shown in one place: the path carries everything needed to rebuild it. */
export interface AppView {
  id: string
  name: string
  place: AppPlace
  /** `sessions` only: the project whose sessions show it (Project.path); unset = every session. Before `projects`: read with `viewProjects`. */
  project?: string
  /** `sessions` only: the projects whose sessions show it; unset = every project. */
  projects?: string[]
  /** The app's router path with its query: `/issues?tab=assigned`. */
  path: string
}

/** The part of Settings the apps read and change. */
export interface AppsSettingsPart {
  /** Installed apps, each with its views. */
  apps: AppInstallation[]
  /** Apps' previews in sessions, before their first installation: their own keys and servers' state (`AppPreviewState`). */
  appPreviews?: Record<string, AppPreviewState>
  /** The Git repositories apps are shared from. */
  appRepositories: AppRepository[]
  /** The order the user dragged the views into (view ids, every place); views not in it follow, by installation. */
  viewOrder: string[]
  /** Included apps marked preinstalled that were installed, or left out, once: none comes back by itself. */
  preinstalledApps?: string[]
  /** An app that moves (shared, copied) takes what its notifications do along (`app.move`). */
  notifications: NotificationSettings
}

/** The apps' settings actions (part of `SettingsAction`, applied by `applySettingsAction`; rules in main/settings.ts). */
export type AppAction =
  /** Adds or replaces an installation (its views included). Main only: it carries where keys go. */
  | { type: 'app.save'; installation: AppInstallation }
  /** Renames an installation. */
  | { type: 'app.rename'; installation: string; name: string }
  /** Removes an installation and its views (its files are main's to remove). */
  | { type: 'app.remove'; id: string }
  /** Adds or replaces one view of an installation. */
  | { type: 'app.view.save'; installation: string; view: AppView }
  /** Removes one view of an installation. */
  | { type: 'app.view.remove'; installation: string; view: string }
  /** One of an app's settings Renshi draws, for a project where the field says so; null unsets it. `installation` = a holder id (an installation's, or a preview's). */
  | { type: 'app.setting'; installation: string; id: string; project?: string; value: AppSettingValue | null }
  /** Included apps marked preinstalled this Renshi decided about (main only). */
  | { type: 'app.preinstalled'; apps: string[] }
  /**
   * A project was added (main only): the sessions views in "All projects" keep to `projects`, those there before, so a
   * new project starts without them.
   */
  | { type: 'app.views.pin'; projects: string[] }
  /** The views in the order they show (a drag in the sidebar). */
  | { type: 'app.view.order'; views: string[] }
  /**
   * What the agent may do with some tools of one of the app's servers (a tool, or every tool of a group); `installation` =
   * a holder id (an installation's, or a preview's), `server` = its name in the manifest, here and in the three below.
   */
  | { type: 'app.connector.access'; installation: string; server: string; access: Record<string, ConnectorAccess> }
  /** Which server an agent uses for the service: its own, or the app's. */
  | { type: 'app.connector.agent'; installation: string; server: string; provider: ProviderId; use: ConnectorUse }
  /** A server given to the agents or not, its tools' choices kept. */
  | { type: 'app.connector.off'; installation: string; server: string; off: boolean }
  /** The Tools tab was opened: the server's "New" marks are seen. */
  | { type: 'app.connector.seen'; installation: string; server: string }
  /** A preview's own keys and servers (main only: keys go through changeAppKeys); null forgets it. */
  | { type: 'app.preview.save'; id: string; preview: AppPreviewState | null }
  /** A preview's Alerts tab: its general switches, or one kind's (`id` = its holder id). */
  | { type: 'app.preview.alerts'; id: string; kind?: string; patch: Partial<NotificationAlerts> }
  /** An app has a new id (it was shared, or copied): its installations and what they may notify follow. */
  | { type: 'app.move'; from: string; to: string }
  /** A repository apps are shared from, added or removed (its apps that are installed stay). */
  | { type: 'app.repository.save'; repository: AppRepository }
  | { type: 'app.repository.remove'; id: string }
