import type { AppItemData } from '../../../shared/core/app-items'
import type { ProviderId } from '../../../shared/core/agents'
import type { Rect } from '../../../shared/core/workspace'
import type { AppSkill } from '../../skills/shared'
import type { AppAlertSettings } from '../../notifications/shared'
import type { AppPageDef } from './pages'
import type { AppSettingValues } from './setting-values'
import type { AppInstallation, AppPlace, AppsSettingsPart, AppView } from './types'

/** On the chat's row of an app's own tool: core's, since the transcript holds it. */
export type { AppToolRow, ForPerson } from '../../../shared/core/agents'

/**
 * Apps: folders of React code the agent writes, run inside Renshi with its own components (`@renshi/ui`),
 * calling services' real APIs through `fetch` (main fills in the keys the user entered, so neither the
 * app nor the agent ever holds them).
 *
 * - An **app** is a folder with a package.json whose `renshi` field describes it (`AppManifest`) and its code. Included apps ship with
 *   Renshi (`resources/apps/vqa/<name>/`, read-only); the user's own live in `~/renshi/apps/<publisher>/<name>/`
 *   (a git repository), copied there from the folder artifact a session built it in ("Install").
 * - An **installation** (`AppInstallation`, in `Settings.apps`) is one named copy of an app with its own
 *   connection, database (`<userData>/app-data/<installation id>/`) and views. An app can be installed
 *   several times (one Linear per organization).
 * - A **view** (`AppView`) is a saved path of an installation shown in one place (a sidebar row…).
 */

/** The file that describes an app: an npm package.json, with what Renshi needs in its `renshi` field. */
export const APP_MANIFEST = 'package.json'
/** The package.json field holding an app's manifest. */
export const MANIFEST_FIELD = 'renshi'
/** Legacy vQA name, kept for data saved before the rename: an app written for vQA has its manifest in `vqa`. */
export const LEGACY_MANIFEST_FIELD = 'vqa'

/** A package.json's manifest: its `renshi` field, else the legacy `vqa` one; undefined when it has neither. */
export function manifestField(pkg: Record<string, unknown>): Record<string, unknown> | undefined {
  const field = pkg[MANIFEST_FIELD] ?? pkg[LEGACY_MANIFEST_FIELD]
  return field && typeof field === 'object' && !Array.isArray(field) ? (field as Record<string, unknown>) : undefined
}

/** A package.json with its manifest under `renshi` (a legacy `vqa` field moved there), for writing it back. */
export function withManifestField(pkg: Record<string, unknown>): Record<string, unknown> {
  const { [LEGACY_MANIFEST_FIELD]: legacy, ...rest } = pkg
  return legacy === undefined || rest[MANIFEST_FIELD] !== undefined ? rest : { ...rest, [MANIFEST_FIELD]: legacy }
}

/** A manifest of its own, before package.json held it (inbox-view.json: the POC's): still read, replaced at the next install. */
export const LEGACY_APP_MANIFESTS = ['vqa-app.json', 'inbox-view.json']
/**
 * The module an app starts from: `app.tsx` exports `routes` (React Router route objects); a default
 * export (a component) is taken as a one-page app. `view.tsx` is the POC's name.
 */
export const APP_ENTRIES = ['app.tsx', 'app.jsx', 'app.ts', 'app.js', 'view.tsx', 'view.jsx', 'view.ts', 'view.js']
/** Optional: code that runs in the app's main process (Node), its exports callable from the app as `server.name(…)`. */
export const APP_SERVER_ENTRIES = ['server.ts', 'server.js']
/** Optional: the app's own tables (Drizzle), from which Renshi writes its migrations (`drizzle/`). */
export const APP_SCHEMA_ENTRIES = ['schema.ts', 'schema.js']

/** Whether the files at the top of a folder make it an app. */
export const isAppFiles = (top: string[]) =>
  LEGACY_APP_MANIFESTS.some((m) => top.includes(m)) || (top.includes(APP_MANIFEST) && APP_ENTRIES.some((e) => top.includes(e)))

/**
 * Ids of apps shipped with Renshi start with this publisher (and their folder is `resources/apps/vqa/`). It keeps its
 * vQA name: installations, notifications and views saved before the rename name `vqa/linear`.
 */
export const INCLUDED_PUBLISHER = 'vqa'
/** The publisher of the apps the user installs from their own sessions. */
export const USER_PUBLISHER = 'you'

/** package.json's `renshi` field, with the package's own version and (unless it repeats them) name and description. */
export interface AppManifest {
  version?: string
  /** package.json's author, set when the app is first shared (the one of the app it is a copy of: package.json's `basedOn`). */
  author?: string
  /** package.json's `license` as written ("MIT", "SEE LICENSE IN LICENSE.md"); unset when it names none. */
  license?: string
  /** `publisher/name`: `vqa/linear`, `you/linear-tickets`. Set by Renshi when it installs the app. */
  id?: string
  /** The app's name (the Marketplace, the install dialog's default installation name). */
  name: string
  description?: string
  /**
   * Its logo: a square SVG, or a square PNG of 256 px or more, in the app's folder, full colour, drawn
   * like a phone app's icon (the mark on its own background). Shown from 40 px down to 14 px; without
   * one, the app's initial on a quiet tile (`AppLogo`).
   */
  icon?: string
  /** The SDK range it was built against (`renshi.sdk`, a semver range; missing = `^1`): `buildApp` refuses an app this Renshi cannot run. */
  sdk?: string
  /** The keys each installation needs, typed at install and kept per installation. */
  keys?: AppKeyDef[]
  /** Its pages that show one item, and the item's address on the web: its links open in the app (./pages.ts). */
  pages?: AppPageDef[]
  /** It has a settings page at the route `/settings`: shown on its page in Settings → Apps (`renshi.settings: true`). */
  settings?: boolean
  /** The settings Renshi draws and keeps for it (`renshi.settings` as a list). */
  fields?: AppSettingDef[]
  /** Its tools and server.ts get the session they are called from, its folder and commands run there (SDK 1.5). */
  session?: boolean
  /** Made for Git repositories: "All projects" leaves out the others, where the user may still add its views. */
  repository?: boolean
  /** Where its views may be placed; unset = everywhere. */
  places?: AppPlace[]
  /** The views it brings: its install makes the first one, where the user says. */
  views?: AppViewDef[]
  /** It is installed once at most: no "Add another". */
  single?: boolean
  /** Installed already for a new user. An included app's only: ignored, as a problem, on any other. */
  preinstalled?: boolean
  /** That page must be filled before the app can work: an installation first opens there. */
  setup?: boolean
  /**
   * SDK 1.6: the keys that make one account (a mailbox), so an installation may hold several (`AppInstallation.accounts`,
   * `./accounts.ts`).
   */
  accounts?: AppAccountsDef
  /** SDK 1.6: its pages may ask the user's agent to write (`write` of `@renshi/app`); Renshi adds the `renshi.writingAgent` setting. */
  write?: boolean
  /**
   * Its MCP servers, each under its own name: what gives the agents tools. One server alone may be written without a
   * name (`"mcp": { "url": … }`): it is read as `default`, the one that takes the installation's name.
   */
  mcp?: Record<string, AppServerDef>
  /**
   * Renshi's to write, at Install / Update app from a preview; it counts for an installed app only, never for a preview.
   * `true`: the user allowed the preview's server.ts all of Node, so it runs `system` whatever its code names. `false`:
   * they did not, so it runs as the preview did (confined), whatever its code names. Never published.
   */
  system?: boolean
}

/** The keys of one account (`renshi.accounts`, SDK 1.6). */
export interface AppAccountsDef {
  /** The manifest's keys that make an account: `MAIL_ADDRESS`, `IMAP_SERVER`, `SMTP_SERVER`, `MAIL_PASSWORD`. */
  keys: string[]
  /** The plain key of the set that names an account: `MAIL_ADDRESS`. */
  label: string
  /** What one is called: "mailbox" ("account" without). */
  noun?: string
  /** Several, as a heading: "Mailboxes" ("Accounts" without). */
  plural?: string
}

/** A view an app brings (`renshi.views`). */
export interface AppViewDef {
  name: string
  /** The app's router path with its query. */
  path: string
  /** A lucide icon's name (`flask-conical`), for its tab; without it, the app's logo. */
  icon?: string
}

/** One setting Renshi draws for an app: behind the gear of its views, and on its page in Settings. */
export interface AppSettingDef {
  id: string
  label: string
  description?: string
  type: 'choice' | 'switch' | 'text'
  /** Kept once per project; unset = once for the app. */
  per?: 'project'
  /** What it shows while nothing is set: "Found automatically". */
  empty?: string
  /** `choice` only: what can be picked; `server` = server.ts's `settingChoices(id)` says. */
  choices?: AppSettingChoice[] | 'server'
}

export interface AppSettingChoice {
  value: string
  label?: string
  /** A quiet word after it: "14 tests". */
  hint?: string
}

/** One of an app's MCP servers (`AppManifest.mcp`): at a vendor, written in the app, or an npm package. */
export type AppServerDef = AppConnectorDef | AppOwnServerDef | AppPackageServerDef

interface AppServerBase {
  /** What it is for, in the agents' briefing (300 characters). */
  about?: string
}

/**
 * The vendor's own Streamable HTTP server, signed in with the installation's keys (`{{NAME}}` in `url` or a header,
 * filled in main: the agent never sees them).
 * `{ "url": "https://mcp.linear.app/mcp", "headers": { "Authorization": "Bearer {{LINEAR_API_KEY}}" } }`.
 */
export interface AppConnectorDef extends AppServerBase {
  url: string
  headers?: Record<string, string>
}

/** Tools written in the app: the named exports of one of its modules. */
export interface AppOwnServerDef extends AppServerBase {
  /** The module, in the app's folder: `mcp/releases.ts`. */
  tools: string
  /** Its tools stay loaded, where an agent would look them up when needed. */
  always?: boolean
  /**
   * A vendor's server of the same manifest (one with `url`) these tools stand in for: the chats get them only while that
   * one is not given (off, an error, not listed yet or waiting for a key), never both (`serverGiven`, `standingAside`).
   */
  insteadOf?: string
}

/** An MCP server from npm, run on this computer over stdio. */
export interface AppPackageServerDef extends AppServerBase {
  /** One of the app's `dependencies`. */
  package: string
  /** Which of the package's programs, when it has several. */
  bin?: string
  args?: string[]
  /** Its variables; `{{NAME}}` = one of the app's keys. */
  env?: Record<string, string>
}

/** The server that takes the installation's name alone: the one an app writes without a name. */
export const DEFAULT_SERVER = 'default'
/** A server's name in the manifest, also in the address of its route and in the settings. */
export const SERVER_NAME = /^[a-z][a-z0-9_]{0,19}$/

export const isRemoteServer = (def: AppServerDef): def is AppConnectorDef => 'url' in def
/** One that is a program on this computer. */
export const isPackageServer = (def: AppServerDef): def is AppPackageServerDef => 'package' in def
/** Tools written in the app (`tool()` of `@renshi/server`), run in its server.ts's program. */
export const isOwnServer = (def: AppServerDef): def is AppOwnServerDef => 'tools' in def

/** A server an app declares, by its name. */
export const appServer = (manifest: Pick<AppManifest, 'mcp'> | undefined, name: string): AppServerDef | undefined =>
  manifest?.mcp && Object.hasOwn(manifest.mcp, name) ? manifest.mcp[name] : undefined

/**
 * The servers of an app that Renshi runs, in the manifest's order: those the agents get and the Tools tab shows. Each kind
 * has its source (main/connector/connector.ts `openSource`).
 */
export const runningServers = (manifest: Pick<AppManifest, 'mcp'> | undefined): { name: string; def: AppServerDef }[] =>
  Object.entries(manifest?.mcp ?? {}).flatMap(([name, def]) => (isRemoteServer(def) || isPackageServer(def) || isOwnServer(def) ? [{ name, def }] : []))

/** The npm packages an app runs as programs on this computer (its `package` servers), each once. */
export const localPrograms = (manifest: Pick<AppManifest, 'mcp'> | undefined): string[] => [
  ...new Set(Object.values(manifest?.mcp ?? {}).flatMap((def) => (isPackageServer(def) ? [def.package] : [])))
]

/** A name as people read it: "Release desk" for release_desk. */
const inWords = (name: string) => {
  const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * A server's own name on screen ("Releases"), where its app has several; undefined for one that goes by the app's name:
 * the only one, and `default`.
 */
export const serverLabel = (manifest: Pick<AppManifest, 'mcp'> | undefined, name: string): string | undefined =>
  name === DEFAULT_SERVER || runningServers(manifest).length < 2 ? undefined : inWords(name)

/** A server as people name it: its own name and its app's where the app has several, else the app's alone. */
export interface ServerNames {
  /** "Releases", or the installation's name: "Linear · Globex". */
  label: string
  /** The installation's name after a server's own: "Release desk". */
  app?: string
}

/** Both in one line: "Releases · Release desk". */
export const serverTitle = ({ label, app }: ServerNames): string => (app ? `${label} · ${app}` : label)

/** The service behind a server, for "Could not reach Linear": the server's name where the app has several, else the app's. */
export const serverService = (manifest: Pick<AppManifest, 'name' | 'mcp'> | undefined, name: string): string =>
  serverLabel(manifest, name) ?? manifest?.name ?? 'the service'

/**
 * One key an app needs: a secret of each installation's own, typed in the install dialog (changed on
 * its page in Settings), kept in the keychain. The app writes `{{NAME}}` in a header or the address
 * of a `fetch` and main puts the value there; its code never sees it. A service that needs more than
 * a secret (its site, an email) has plain fields beside it, typed together.
 */
export interface AppKeyDef {
  /** The placeholder's name: `LINEAR_API_KEY`. */
  name: string
  /** `false`: a plain field, shown as it is typed and kept in the settings. */
  secret?: boolean
  /** `site`: a web address, of which the site is kept (`https://acme.atlassian.net`). */
  format?: 'site'
  /** A plain field's example: "acme.atlassian.net". */
  placeholder?: string
  /** What the install dialog and the installation's page show: "Linear API key". */
  label?: string
  /** The service it belongs to, for "Linear did not accept this key". */
  service?: string
  /** Where to get one ("Get a key"). */
  link?: string
  description?: string
  /**
   * A secret's only destinations (origins): `https://api.linear.app`, `https://*.linear.app` (its subdomains),
   * `http://localhost` (any port), `{{JIRA_SITE}}` (a site key's value). Without it: the `link`'s host (minus `www.`)
   * and its subdomains, the connector's origin and every site key's value. Main refuses to fill the secret elsewhere.
   */
  hosts?: string[]
  /**
   * A key that may stay empty: the forms and checks do without it. A plain one fills `{{NAME}}` as '' (a header left empty
   * is not sent); a secret never: what names it waits for it (a server too), and a blank field keeps it (`fillsEmpty`).
   */
  optional?: boolean
  /**
   * Main fills its `{{NAME}}` in a request's body too (a string body: JSON-RPC sends the key, the database and the login
   * in its JSON). Only these keys are filled there, any other `{{…}}` stays; a secret only toward its hosts, as in a
   * header. The app escapes any other text it puts in a body so it cannot bring a `{{` (in JSON, `{` as `\u007b`).
   */
  inBody?: boolean
  /** A secret that may be given to a program on this computer (`env` of a `package` server): refused there without it. */
  local?: boolean
}

/**
 * What an app's server.ts `describeKeys(values)` says about its key fields once a site key holds an address: run on the
 * plain values typed so far, with no secret, its fetch kept to the typed site's origin. Before an address, the site
 * keys alone show.
 */
export interface KeysDescription {
  /** The keys to show, by name, in manifest order; absent = all. Keys not shown are neither required nor saved, except one `fill` gives. */
  show?: string[]
  /** Values for fields the user has not typed in (a database name). */
  fill?: Record<string, string>
  /** A plain field's choices: shown as a select when there are several. */
  choices?: Record<string, string[]>
  /** A quiet word after a field's label: `{ ODOO_LOGIN: 'Odoo 18 and earlier' }`. */
  hints?: Record<string, string>
  /** One quiet line under the fields: "Odoo 19". */
  line?: string
  /** Numbered steps above the line, for a key that must be fetched from the service (at most 6). */
  steps?: string[]
  /** A field's label instead of the manifest's ("App password"). */
  labels?: Record<string, string>
  /** Where to get a key instead of its manifest `link`, with the link's words ("Get one"); https only. */
  links?: Record<string, { label: string; url: string }>
  /** The address is wrong: said under that field ("No Odoo at this address."); Install stays disabled. */
  problem?: { key: string; line: string }
}

/**
 * What the app's own check (`checkKey(name, value)` in its server.ts, or `checkKeys()` for all its keys
 * together, kept under the secret one) said: refused, or accepted with, if the app says so, what it is
 * connected to ("Acme", "Mara Keller").
 */
export interface AppKeyCheck {
  ok: boolean
  /** Refused because of another key than the one it is kept under: the site of a token. */
  key?: string
  /** Refused: what to say under the field instead of "‹service› did not accept this key." */
  line?: string
  /** Refused because the service could not be reached (SDK 1.7): a background re-check keeps a check that passed. */
  away?: boolean
  account?: string
  user?: string
}

/** By key name, what a check said; null when it could not run (no check, offline). */
export type AppKeyChecks = Record<string, AppKeyCheck | null>

/** Where an app's files are: a folder artifact being built, or an installation (its app's folder). */
export type AppSource = { kind: 'artifact'; sessionId: string; artifactId: string } | { kind: 'installation'; installationId: string }

export const appKey = (source: AppSource) =>
  source.kind === 'artifact' ? `artifact:${source.sessionId}:${source.artifactId}` : `installation:${source.installationId}`

/** The running app a key names. */
export function appOfKey(key: string): AppSource {
  const [kind, id, artifactId] = key.split(':')
  return kind === 'artifact' ? { kind, sessionId: id, artifactId } : { kind: 'installation', installationId: id }
}

// ---- whose key and connector an app uses: an installation's, or its preview's own ------------------------

/**
 * An app's preview in a session before its first installation: its own keys (values in the keychain, under
 * `<holder>:<NAME>`), what the app's check said about them, and its servers' tools. The first Install moves all of it
 * to the installation (`Settings.appPreviews`, keyed by the preview's holder id).
 */
export interface AppPreviewState {
  sessionId: string
  artifactId: string
  /** Edit with the agent: the installation it runs as (its keys and connector, and a copy of its data). */
  installation?: string
  keys?: string[]
  keyValues?: Record<string, string>
  keyChecks?: Record<string, AppKeyCheck>
  /** As `AppInstallation.keyHosts`. */
  keyHosts?: Record<string, string[]>
  /** As `AppInstallation.connectors` and `connector`. */
  connectors?: AppConnectors
  connector?: AppConnectorState
  /**
   * Its Alerts tab: what each kind of its notifications would do (In the list / Banner / Sound). The preview's own:
   * never an installation's, and no Install or Update app carries them (they outlive the first Install).
   */
  alerts?: AppAlertSettings
  /**
   * The user let its server.ts have all of Node (check_app's one question, or Full access): it runs `system`, its
   * packages' install scripts run, and Install / Update app / Publish carry it (`renshi.system`). Kept after Install.
   */
  allowed?: true
  /** Its settings Renshi draws, its own; unset, those of the installation it runs as (`settingValues`). The first Install takes them. */
  settings?: AppSettingValues
  /** What the user declined it at that question ("run commands"): not asked again. Kept after Install. */
  declined?: string[]
}

/**
 * Settings actions the renderer may not send (`src/main/ipc/settings.ts` refuses them): they carry `keyValues`,
 * `keyHosts` or a preview's `installation`, which decide where keys go; main writes them through `saveHolder`. And what
 * main alone decides (`app.preinstalled`).
 */
export const MAIN_ONLY_APP_ACTIONS: readonly string[] = ['app.save', 'app.preview.save', 'app.move', 'app.preinstalled', 'app.views.pin']

/** A preview's holder id (`artifact:<session>:<artifact>`, its `appKey`); an installation's is its own id. */
export const previewHolderId = (sessionId: string, artifactId: string) => appKey({ kind: 'artifact', sessionId, artifactId })
export const isPreviewHolder = (id: string) => id.startsWith('artifact:')

/**
 * What holds an app source's keys and servers' state: an installation; or, for a preview, the installation made from it
 * (it runs as that one), else the preview itself.
 */
export interface AppHolder {
  id: string
  /** Set when the holder is an installation. */
  installation?: AppInstallation
  keys?: string[]
  keyValues?: Record<string, string>
  keyChecks?: Record<string, AppKeyCheck>
  keyHosts?: Record<string, string[]>
  /** Its servers' state, by server name (`connectorOf`). */
  connectors?: AppConnectors
}

/** The state of an app's servers, by their names in the manifest. */
export type AppConnectors = Record<string, AppConnectorState>

/** What is saved of a holder's servers: one saved before an app could have several is its `default` one. */
export const savedConnectors = (saved: { connectors?: AppConnectors; connector?: AppConnectorState } | undefined): AppConnectors | undefined =>
  saved?.connectors ?? (saved?.connector && { [DEFAULT_SERVER]: saved.connector })

/** The same as it is saved: the `default` one also where an older Renshi reads it. */
export const connectorsToSave = (connectors: AppConnectors | undefined): { connectors?: AppConnectors; connector?: AppConnectorState } => ({
  connectors,
  connector: connectors?.[DEFAULT_SERVER]
})

/** The state of one of a holder's servers. */
export const connectorOf = (found: Pick<AppHolder, 'connectors'> | undefined, server: string): AppConnectorState | undefined =>
  found?.connectors && Object.hasOwn(found.connectors, server) ? found.connectors[server] : undefined

type HolderSettings = Pick<AppsSettingsPart, 'apps' | 'appPreviews'>

/** The installation a preview runs as: the one it was opened from (Edit with the agent), or the one made from it. */
export function previewInstallation(settings: HolderSettings, { sessionId, artifactId }: { sessionId: string; artifactId: string }): AppInstallation | undefined {
  const of = settings.appPreviews?.[previewHolderId(sessionId, artifactId)]?.installation
  return settings.apps.find((a) => a.id === of) ?? settings.apps.find((a) => a.builtIn?.sessionId === sessionId && a.builtIn.artifactId === artifactId)
}

const installationHolder = (found: AppInstallation): AppHolder => ({
  id: found.id,
  installation: found,
  keys: found.keys,
  keyValues: found.keyValues,
  keyChecks: found.keyChecks,
  keyHosts: found.keyHosts,
  connectors: savedConnectors(found)
})

const previewHolder = (id: string, preview: AppPreviewState | undefined): AppHolder => ({
  id,
  keys: preview?.keys,
  keyValues: preview?.keyValues,
  keyChecks: preview?.keyChecks,
  keyHosts: preview?.keyHosts,
  connectors: savedConnectors(preview)
})

export function appHolder(settings: HolderSettings, source: AppSource): AppHolder | undefined {
  if (source.kind === 'installation') {
    const found = settings.apps.find((a) => a.id === source.installationId)
    return found && installationHolder(found)
  }
  const built = previewInstallation(settings, source)
  if (built) return installationHolder(built)
  const id = previewHolderId(source.sessionId, source.artifactId)
  return previewHolder(id, settings.appPreviews?.[id])
}

/** A holder by its id (an installation's, or a preview's even before it saved anything). */
export function holderById(settings: HolderSettings, id: string): AppHolder | undefined {
  if (!isPreviewHolder(id)) {
    const found = settings.apps.find((a) => a.id === id)
    return found && installationHolder(found)
  }
  return previewHolder(id, settings.appPreviews?.[id])
}

/** A preview's tabs a link in the agent's answer can open (`previewTabLink`). */
export type PreviewLinkTab = 'notifications'

// `vqa://`: legacy vQA name, kept for data saved before the rename (old transcripts).
const PREVIEW_LINK = /^(?:renshi|vqa):\/\/preview\/([^/?#]+)\/(notifications)$/

/**
 * A link from the agent's answer to a tab of an app it builds in this session (`renshi://preview/<artifact>/<tab>`,
 * internal like `renshi://settings/…`): the chat shows it as a chip that opens the tab.
 */
export const previewTabLink = (source: { artifactId: string }, tab: PreviewLinkTab) => `renshi://preview/${encodeURIComponent(source.artifactId)}/${tab}`

export function parsePreviewTabLink(href: string | undefined): { artifactId: string; tab: PreviewLinkTab } | undefined {
  const m = href ? PREVIEW_LINK.exec(href) : null
  return m ? { artifactId: decodeURIComponent(m[1]), tab: m[2] as PreviewLinkTab } : undefined
}

/** The preview a holder id names (`artifact:<session>:<artifact>`). */
export function previewSource(id: string): Extract<AppSource, { kind: 'artifact' }> | undefined {
  const m = /^artifact:([^:]+):(.+)$/.exec(id)
  return m ? { kind: 'artifact', sessionId: m[1], artifactId: m[2] } : undefined
}

/** An app compiled by main: one module script (see `compile.ts`), and the CSS its Tailwind classes need. */
export interface AppBuild {
  name: string
  description?: string
  /** The manifest's icon as a data URL. */
  icon?: string
  /** An ES module whose default export, called with the host's `require`, returns the entry module's exports. */
  bundle?: string
  css?: string
  /** Its manifest asks for the session its page shows in (`"session": true`). */
  session?: boolean
  /** It has a server.ts, loaded in main. */
  server?: boolean
  /** The settings Renshi draws for it. */
  fields?: AppSettingDef[]
  /** Why its latest version is not the one running: its migrations fail on this installation's data. */
  updateError?: string
  /** Why it did not compile: a missing manifest or entry, a syntax error (file:line:column). */
  error?: string
}

export interface AppFetchRequest {
  url: string
  method?: string
  headers?: Record<string, string>
  body?: string
}

export interface AppFetchResponse {
  status: number
  statusText: string
  headers: Record<string, string>
  body: string
}

/**
 * Main's answer to a page's request that needs a key not entered yet: the page's fetch throws `noKey` (`appActions`).
 * An answer, not a thrown error, as Electron logs every call that throws: no key yet is the app's not-connected state.
 */
export interface AppNoKey {
  noKey: string
}

/** How check_app shows a preview for its picture, instead of as the user has it: the page's width in CSS px, its theme. */
export interface PreviewLook {
  width?: number
  theme?: 'light' | 'dark'
}

/** What a rendered app reported last: for the agent's `check_app`. */
export interface AppReport {
  at: number
  /** Rendered and no request pending for a moment. */
  settled: boolean
  errors: string[]
  requests: { method: string; url: string; status?: number; error?: string; ms?: number }[]
  /** Where it is on screen, in CSS px of the app window, while it shows. */
  rect?: Rect
}

/** A statement on an installation's own SQLite database. */
export interface AppSqlRequest {
  op: 'query' | 'run' | 'exec'
  sql: string
  /** Positional (`?`) as an array, named (`:name`) as an object. */
  params?: unknown[] | Record<string, unknown>
}

export type AppSqlResult = Record<string, unknown>[] | { changes: number; lastInsertRowid: number } | null

/** Whether a folder artifact was installed as an app, and whether the installed copy is older than the artifact. */
export interface AppInstallStatus {
  /** The app it was installed as (`you/<name>`). */
  app?: string
  /** Its installations. */
  installations: number
  /** The artifact differs from it. */
  outdated: boolean
  /** It is shared: the button publishes. */
  repository?: string
  /**
   * Whether its changes work with the installed data, tried on a copy: `unchecked` = its tables changed since the agent
   * last checked it, `fails` = not with the data of `installation`.
   */
  data?: { state: 'works' } | { state: 'unchecked' } | { state: 'fails'; installation: string }
}

/** A skill in its app's Skills tab; `left`: why the agents do not get it. */
export type SourceSkill = AppSkill & { left?: string }

/** An app's skills, and what is wrong in its files (those skills are left out). */
export interface SourceSkills {
  skills: SourceSkill[]
  problems: string[]
}

/** What the install dialog fills in. */
export interface AppInstallOptions {
  name: string
  /** Its keys, by name. */
  keys: Record<string, string>
  /** What the app's check said about them (the dialog checked them before installing). */
  checks?: AppKeyChecks
  /** The artifact it was installed from (its preview's data becomes the installation's). */
  builtIn?: { sessionId: string; artifactId: string }
  /** A shared app's download (`download`): its files become the app's with this installation, not before. */
  staged?: string
  /** Where its first view shows (the dialog's Show in); none: no view is made. */
  show?: Pick<AppView, 'place' | 'projects'>
}

/** "Install" / "Update app" on a folder artifact: the app's id, and the installations whose connector it just brought. */
export type AppFilesResult =
  /** `connectorAdded`: installations whose connector listed tools for the first time with this update (the toast's Review). */
  | { ok: true; app: string; connectorAdded: string[] }
  /** Another session changed the app since this one started: nothing was changed. */
  | { ok: false; problem: 'behind' }

/** The keys the agent's check_app waits on (the composer's card): the app, what it misses, where it is saved. */
export interface AppKeyRequest {
  source: AppSource
  /** The holder they are saved to (`AppHolder.id`). */
  holder: string
  /** The app's name: "Sentry triage needs a Sentry token". */
  app: string
  defs: AppKeyDef[]
}

/** Keys entered: saved, or the names of those the service refused (nothing was saved). */
export type AppKeysResult = { ok: true } | { ok: false; refused: string[]; /** The check's own words, by refused key. */ lines?: Record<string, string> }

/**
 * An app in the Marketplace: shipped with Renshi, the user's own, or shared from a repository the user added
 * (there before it is installed). `AppListing.owner` says who may change it: Edit with the agent, else Make my own copy.
 */
export interface AppListing {
  id: string
  /** What is installed here; for a shared app that is not, its latest published version's. */
  manifest: AppManifest
  /** Shipped with Renshi (read-only). */
  included: boolean
  /** The manifest's icon as a data URL. */
  icon?: string
  /** Its README.md: what it does, for the About tab. */
  about?: string
  /** Who publishes it ("Mara Keller", "Renshi" for the included apps); unset for the user's own apps that were never shared. */
  author?: string
  /** A LICENSE, LICENCE or COPYING file (`.md`, `.txt` too) at the app's root. */
  licenseFile?: boolean
  /**
   * From a Git repository (or installed from one no longer followed) that the user is not known to publish to:
   * "Not reviewed by Renshi".
   */
  unreviewed?: boolean
  /** The user may change it: their own, or shared from a repository they can publish to (or might: only GitHub says in advance). */
  owner: boolean
  /** The version on this computer, and when it was published (its own files' date when it never was). */
  version?: string
  versionAt?: number
  /** Where it is shared. */
  repository?: { id: string; name: string; url: string }
  /** Every version published, newest first; empty when it never was. */
  history: AppVersion[]
  /** A published version newer than the installed one, with the keys the installed one did not ask for. */
  update?: { version: string; keys: AppKeyDef[] }
  /** The update is being tried and applied. */
  updating?: boolean
  /** The last try of `update.version`: it does not work here, nothing was changed. */
  updateFailed?: AppUpdateFailure
}

/** One Publish of a shared app: an annotated tag `<app>@<version>` of its repository. */
export interface AppVersion {
  version: string
  at: number
  /** Who published it. */
  by: string
  /** "What's new", one line each. */
  news: string[]
}

export interface AppUpdateFailure {
  version: string
  /** The installation whose data it does not work with; unset when the version itself is broken. */
  installation?: string
  /** For whoever publishes the app. */
  details: string
}

/** Update: done (with the installations whose connector it brought), keys the service refused, or a failed trial (nothing changed). */
export type AppUpdateResult = { ok: true; connectorAdded: string[] } | { ok: false; refused: string[]; lines?: Record<string, string> } | { ok: false; failed: AppUpdateFailure }

/** A Git repository apps are shared from (`Settings.appRepositories`): added from a link, or shared to. */
export interface AppRepository {
  /** Its apps' publisher (`acme.renshi-apps/flaky-tests`), made from the address: the same on every computer. */
  id: string
  /** What `git` fetches: an https, ssh or file address. */
  url: string
}

export interface AppRepositoryInfo extends AppRepository {
  /** "acme/renshi-apps", or the address on another host. */
  name: string
  /** How many apps it holds. */
  apps: number
  /** Unset when nobody can tell before a push (not on GitHub, or not signed in to it). */
  canPublish?: boolean
  /** Anyone can read it. */
  public?: boolean
  /** One app is the whole repository: it has no room for another. */
  oneApp?: boolean
  /** The last check found it gone, or closed to the user. Its apps keep working. */
  lost?: boolean
}

/**
 * Why a repository could not be reached. `login`: the GitHub account that was refused; `cause` (GitHub only): no
 * account signed in, its sign-in expired, the GitHub CLI missing (`page`: its install page, where Renshi cannot install
 * it), no such repository (or one it cannot see), or one it can only read; `host`: another host's name; `details`:
 * Git's own words.
 */
export type AppRepositoryProblem =
  | { problem: 'offline' }
  | {
      problem: 'access'
      name: string
      login?: string
      github: boolean
      cause?: 'signed-out' | 'expired' | 'gh-missing' | 'not-found' | 'read-only'
      page?: string
      host?: string
      details?: string
    }

/**
 * Nothing was shared or changed, and `message` says why. `details`: the host's whole words; `fix`: the problem, for the
 * agent to fix; `action`: what may help, trying again or installing Git.
 */
export type AppRefusal = { ok: false; problem: 'refused'; message: string; details?: string; fix?: string; action?: 'again' | 'install-git' }

/** What a link holds (Add from link, as it is pasted). */
export type AppLinkResult = { name: string; apps: Pick<AppListing, 'id' | 'manifest' | 'icon'>[] } | { problem: 'none' } | AppRepositoryProblem

/** Where a first shared repository may go: the user's account and the organizations they may create one in. */
export interface AppShareOwners {
  /** The account signed in to the GitHub CLI. */
  login: string
  owners: string[]
  /** The current project's organization when it is one of them, else the account. */
  owner: string
}

/**
 * Why there are no owners: the GitHub CLI is missing (`page`: its install page, where Renshi cannot install it), signed
 * out, its sign-in expired, or no network.
 */
export type AppGithubProblem = { problem: 'missing'; page?: string } | { problem: 'signed-out' | 'expired' | 'offline' }

export type AppShareTarget = { kind: 'new'; owner: string; name: string; visibility: 'private' | 'public' } | { kind: 'existing'; address: string; /** The user knows anyone can read it. */ public?: boolean }

/** Share: done, or why not (nothing was shared): the name is taken on GitHub, the repository cannot be reached, or `message` in the host's own words. */
export type AppShareResult =
  | {
      ok: true
      app: string
      url: string
      visibility?: 'private' | 'public' | 'internal'
      organization?: string
      /** Its access page on GitHub, for who may use it. */
      manage?: string
      /** Shared, but a step after it failed here (this computer still runs the user's own one), and why. */
      notice?: string
      details?: string
    }
  | { ok: false; problem: 'exists'; name: string }
  /** Anyone can read that repository: the user has to say so (`AppShareTarget.public`). */
  | { ok: false; problem: 'public'; name: string }
  | ({ ok: false } & AppRepositoryProblem)
  | AppRefusal

/** What the Publish dialog starts with: the number Renshi gives it, and the agent's "What's new". */
export interface AppPublishDraft {
  version: string
  news: string
}

/** Publish: done, or why not (nothing was sent or changed). `behind`: the app changed since this edit started (no version: pushed by hand). */
export type AppPublishResult =
  | { ok: true; version: string }
  | { ok: false; problem: 'behind'; version?: string; by: string; at: number }
  | ({ ok: false } & AppRepositoryProblem)
  | AppRefusal

/** A name for an app's folder and id: lower case, dashes. */
export function appSlug(name: string): string {
  return (
    name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'app'
  )
}

/** The drag type of an app's object (`draggable(object)` in `@renshi/app`), dropped on a chat's composer. */
export const APP_OBJECT_DRAG_TYPE = 'application/x-renshi-app-object'

export type { AppItemData } from '../../../shared/core/app-items'
export { problemCount } from '../../../shared/core/app-items'

/** An item crossing from an app to Renshi (the drag's data, "Attach to chat", `startSession`): main names the app and installation. */
export interface AppObject extends AppItemData {
  source: AppSource
  /** The session whose workspace showed the page: its `files` may be the app's of that session. */
  sessionId?: string
}

/** Where an item came from: its app (id for its logo, none for a preview not installed yet) and the installation. */
export interface AppItemOrigin {
  app: { id?: string; name: string }
  /** None for an app's preview with no installation made from it. */
  installation?: { id: string; name: string }
}

// ---- an installation's servers: their tools, for the agents ----------------------------------------------

/** What the agent may do with one tool of a server: call it, ask the user first, or not see it at all. */
export type ConnectorAccess = 'allow' | 'ask' | 'off'

/** One tool of a server, as the Tools tab lists it (its input schema stays in main). */
export interface ConnectorTool {
  /** The vendor's name: `save_issue`. */
  name: string
  /** The vendor's title, if it gives one. */
  title?: string
  description?: string
  /** The server marks it read-only (`readOnlyHint`): Allow by default, the others Ask. */
  readOnly?: boolean
  /**
   * A tool written in the app says when the user is asked (`ToolDef.asks`); a vendor's has none. `command`: it runs the
   * project's code through Renshi, whose Ask is the commands' (once after an agent changed files), not a card per call.
   */
  asks?: ToolAsks
  /** It appeared after the first listing: "New" until the Tools tab was opened after that. */
  addedAt?: number
  /** SDK 1.6: an app's own tool whose call shows in the chat as this page of the app (`ToolDef.page`). */
  page?: `/${string}`
  /** SDK 1.6: an app's own tool only its pages call (`visibility: ['app']`): never the agent's. */
  pageOnly?: true
}

/**
 * When an app's own tool asks the user before an agent's call: never, each time, for the project's code it runs, or
 * `always` (SDK 1.6: each call, even in Full access, and the user cannot set it to Allow: sending an email).
 */
export type ToolAsks = 'never' | 'each' | 'command' | 'always'

/** Which server to a service an agent uses in its Renshi chats: its own (configured in the agent), or this installation's. */
export type ConnectorUse = 'own' | 'ours'

/** One of an installation's servers: the tools last listed, the user's choices, and whether it answered. */
export interface AppConnectorState {
  /** The user turned it off for the agents: they do not get it. Its tools keep the choices made for them. */
  off?: true
  /** The tools as last listed (at install, launch, a key change, a chat's start). */
  tools?: ConnectorTool[]
  /** The user's choice per tool; a tool without one is on its default (`defaultAccess`). */
  access?: Record<string, ConnectorAccess>
  /** The user's pick per agent; without one, an agent with a connector of its own keeps it. */
  agents?: Partial<Record<ProviderId, ConnectorUse>>
  /** When the tools were last listed. */
  listedAt?: number
  /**
   * Why the last listing failed: `unreachable` (nothing answered), `refused` (the key), `missing` (no MCP server at the
   * address: a 404, an Odoo without one; the chats do not get it), or the server's message.
   */
  error?: string
  /** When the Tools tab was last opened ("New" marks tools added after). */
  seenAt?: number
}

/** A tool's access when the user has not set one: what an app's own tool says, else reading is allowed and anything else asks. */
export const defaultAccess = (tool: Pick<ConnectorTool, 'readOnly' | 'asks'>): ConnectorAccess =>
  tool.asks ? (tool.asks === 'never' ? 'allow' : 'ask') : tool.readOnly ? 'allow' : 'ask'

/** Which group of the Tools tab a tool is in: it reads, it runs the project's code, or it writes. */
export const toolGroup = (tool: Pick<ConnectorTool, 'readOnly' | 'asks'>): 'read' | 'command' | 'write' =>
  tool.readOnly ? 'read' : tool.asks === 'command' ? 'command' : 'write'

/** A tool's access now: the user's choice, else its default. An `always` tool may be Off, never Allow. */
export const toolAccess = (state: AppConnectorState | undefined, tool: ConnectorTool): ConnectorAccess => {
  const chosen = state?.access?.[tool.name] ?? defaultAccess(tool)
  return tool.asks === 'always' && chosen === 'allow' ? 'ask' : chosen
}

/** A tool's name as people read it: its title, else its name in plain words ("Save issue" for save_issue). */
export function connectorToolLabel(tool: Pick<ConnectorTool, 'name' | 'title'>): string {
  if (tool.title?.trim()) return tool.title.trim()
  return inWords(tool.name)
}

/**
 * What the tools' settings add up to, in one line: "Reads freely · asks before 9 changes", "Reads and changes
 * freely", "35 of 36 reads allowed · asks before 1 read and 30 changes · 2 off", "All 23 tools off".
 */
export function connectorSummary(state: AppConnectorState | undefined): string {
  // A tool only the app's pages call is no choice of the user's.
  const all = (state?.tools ?? []).filter((t) => !t.pageOnly)
  if (!all.length) return ''
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
  const off = all.filter((t) => toolAccess(state, t) === 'off').length
  if (off === all.length) return `All ${all.length} tools off`
  // The tools that run the project's code are said apart: their Ask is the commands'.
  const commands = all.filter((t) => toolGroup(t) === 'command' && toolAccess(state, t) !== 'off')
  const tools = all.filter((t) => toolGroup(t) !== 'command')
  const count = (read: boolean, access: ConnectorAccess) => tools.filter((t) => !!t.readOnly === read && toolAccess(state, t) === access).length
  const reads = tools.filter((t) => t.readOnly).length
  const writes = tools.length - reads
  const [readsAllowed, writesAllowed] = [count(true, 'allow'), count(false, 'allow')]
  const asking = commands.some((t) => toolAccess(state, t) === 'ask')
  const code = commands.length ? [asking ? 'asks before running the project’s code' : 'runs the project’s code freely'] : []
  if (readsAllowed === reads && writesAllowed === writes && !off && !asking) return ['Reads and changes freely', ...code].join(' · ')
  const parts: string[] = []
  if (reads && readsAllowed === reads) parts.push('reads freely')
  else if (readsAllowed) parts.push(`${readsAllowed} of ${reads} reads allowed`)
  if (writes && writesAllowed === writes) parts.push('changes freely')
  else if (writesAllowed) parts.push(`${plural(writesAllowed, 'change')} allowed`)
  const asks = [count(true, 'ask') && plural(count(true, 'ask'), 'read'), count(false, 'ask') && plural(count(false, 'ask'), 'change')].filter(Boolean)
  if (asks.length) parts.push(`asks before ${asks.join(' and ')}`)
  parts.push(...code)
  if (off) parts.push(`${off} off`)
  const line = parts.join(' · ')
  return line.charAt(0).toUpperCase() + line.slice(1)
}

/** An agent's own server to the service of an app's. */
export interface OwnConnector {
  /** Its name in the agent's configuration: `claude.ai Linear`, `linear`. */
  name: string
  /** "claude.ai", "Claude Code's settings", "Codex's settings", "Copilot's settings". */
  from: string
}

/** By server of an app, per agent: its own connector to the same service, if it has one working. */
export type AgentConnectors = Record<string, Partial<Record<ProviderId, OwnConnector>>>

