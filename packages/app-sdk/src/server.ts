import type { DatabaseSync } from 'node:sqlite'
import type { Duplex } from 'node:stream'
import type { ToolMaker } from './session'
import type { AppAccountInfo, ProjectInfo, RunResult, ServerNotifications, ServerSession, SettingChoice, SettingValue, SqlParams } from './types'

/**
 * `@renshi/server`: what an app's server.ts gets from Renshi (it runs in Renshi's main process). Apart from the pages' modules
 * (`@renshi/app-sdk/server`), so the renderer's program never needs Node's types.
 */

/** `db` of `@renshi/server`: the same database as `db` of `@renshi/app`, synchronous. */
export interface ServerDatabase {
  query<T = Record<string, unknown>>(sql: string, params?: SqlParams): T[]
  run(sql: string, params?: SqlParams): RunResult
  exec(sql: string): void
}

/**
 * A mail server to sign in to (`mailConnection`, SDK 1.4). Each field may hold keys as `{{NAME}}`, filled by Renshi: the
 * password never reaches server.ts. `server` takes plain keys only (a secret never decides where it goes), and every
 * secret in `user` or `password` goes only to a server its `hosts` name (`imaps://{{IMAP_SERVER}}`, `smtps://…`).
 */
export interface MailConnectionOptions {
  protocol: 'imap' | 'smtp'
  /**
   * "imap.example.com:993", or a key holding it: `{{IMAP_SERVER}}`. 993 (IMAP) and 465 (SMTP), the default, start TLS at
   * once; any other port starts with STARTTLS. The certificate is checked; only this computer (a local bridge) may go
   * unencrypted.
   */
  server: string
  /** Who signs in: `{{MAIL_ADDRESS}}`. */
  user: string
  /** `{{MAIL_PASSWORD}}`. */
  password: string
  /**
   * SDK 1.6: the account whose keys fill the fields (`AppAccountInfo.id`), and whose frozen hosts they may go to; without
   * it, the first account. An unknown one rejects with `MAIL_NO_KEY`.
   */
  account?: string
}

/** A signed-in connection (`mailConnection`). */
export interface MailConnection extends Duplex {
  /** Who it signed in as: \`user\` filled in (the mailbox's address, for a From), absent when \`user\` held a secret. */
  readonly user?: string
  /** The server it reached (SDK 1.4), as people write it: "imap.example.com", with its port when not the usual one. */
  readonly server?: string
}

/**
 * Why `mailConnection` failed, as the error's `code`: the server refused the password (its words in the message),
 * could not be reached or did not speak, showed a certificate that does not check, Renshi refused the connection (a
 * secret toward a server not in its hosts, one of Renshi's ports, this computer's network from a preview), or a key is
 * not entered yet. `MAIL_UNREACHABLE` (SDK 1.7): the server could not be reached at all (no such name, the network down,
 * the connection refused or cut, closed before its greeting, no answer in time): the network or the server away, not
 * what the user typed. Since 1.7 these connection failures report `MAIL_UNREACHABLE` to every app, whatever SDK it
 * declares; they reported `MAIL_SERVER` before.
 */
export type MailErrorCode = 'MAIL_PASSWORD' | 'MAIL_SERVER' | 'MAIL_UNREACHABLE' | 'MAIL_CERTIFICATE' | 'MAIL_REFUSED' | 'MAIL_NO_KEY'

/** Where a mailbox's servers are, found from its address (`mailServers`, SDK 1.4). */
export interface MailServers {
  /** The provider, when known: `google` (Gmail, Google Workspace), `microsoft` (refused: reading needs Microsoft's sign-in), or its name ("iCloud"). */
  provider?: string
  /** "imap.example.com:993". */
  imap?: string
  /** "smtp.example.com:465". */
  smtp?: string
  /** How: a known provider, the domain's DNS (SRV records, its MX), `imap.` / `smtp.` of the domain, or nothing found. */
  source: 'provider' | 'dns' | 'guess' | 'none'
}

/** `@renshi/server`: what an app's server.ts gets from Renshi (it runs in Renshi's main process). */
export interface ServerModule {
  readonly db: ServerDatabase
  /** The database's connection, for Drizzle: `drizzle({ client: sqlite })`. */
  readonly sqlite: DatabaseSync
  /** fetch, with the installation's keys as `{{NAME}}`. */
  fetch(input: string | URL, init?: RequestInit): Promise<Response>
  readonly notifications: ServerNotifications
  projects(): ProjectInfo[]
  sessions(): ServerSession[]
  /**
   * SDK 1.5: one of the app's settings Renshi draws (`renshi.settings`), as it is now: undefined while nothing is chosen (a
   * switch: false). `project` (its path) for a field kept `"per": "project"`.
   */
  setting(id: string, project?: string): SettingValue | undefined
  /** SDK 1.6: the installation's accounts (manifest `accounts`), the first one first: never a secret. */
  accounts(): AppAccountInfo[]
  /** SDK 1.5: a tool of the app's own server (`renshi.mcp.<name>.tools`), exported by name from that module. */
  tool: ToolMaker
  /** The app's own folder (its source). */
  readonly dir: string
  /** A folder for the files the installation keeps (created on first use). */
  readonly dataDir: string
  /**
   * A connection to a mail server that Renshi opened, encrypted and signed in to with the installation's keys (SDK 1.4).
   * It begins with a greeting as if the server had just answered: `* PREAUTH …` (IMAP) or `220 …` (SMTP). Give it to
   * ImapFlow (`transport`) or Nodemailer (`getSocket`), which Renshi provides. Rejects with a `MailErrorCode`.
   */
  mailConnection(options: MailConnectionOptions): Promise<MailConnection>
  /** Where the mailbox of `address` is served, from a known provider, its domain's DNS, or a guess (SDK 1.4). */
  mailServers(address: string): Promise<MailServers>
}

/** SDK 1.5: `export function settingChoices(id, project?)` of a server.ts, for a field with `"choices": "server"`. */
export type SettingChoices = (id: string, project?: string) => SettingChoice[] | string[] | Promise<SettingChoice[] | string[]>

/** SDK 1.6: `export function onAccountRemoved(account)` of a server.ts: the user removed that account; drop its data. */
export type OnAccountRemoved = (account: string) => void | Promise<void>

export type { AppAccountInfo, SettingChoice, SettingValue }
export type { AgentAnswer, AppSession, ChangedFile, JobEnd, LostJob, OldTestBatch, SessionCommand, SessionJob, ToolCaller, ToolContext, ToolDef, ToolMaker } from './session'
