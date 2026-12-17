import type { DatabaseSync } from 'node:sqlite'
import type { ToolMaker } from './session'
import type { ProjectInfo, RunResult, ServerNotifications, ServerSession, SettingChoice, SettingValue, SqlParams } from './types'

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
   * SDK 1.3: one of the app's settings Renshi draws (`renshi.settings`), as it is now: undefined while nothing is chosen (a
   * switch: false). `project` (its path) for a field kept `"per": "project"`.
   */
  setting(id: string, project?: string): SettingValue | undefined
  /** SDK 1.3: a tool of the app's own server (`renshi.mcp.<name>.tools`), exported by name from that module. */
  tool: ToolMaker
  /** The app's own folder (its source). */
  readonly dir: string
  /** A folder for the files the installation keeps (created on first use). */
  readonly dataDir: string
}

/** SDK 1.3: `export function settingChoices(id, project?)` of a server.ts, for a field with `"choices": "server"`. */
export type SettingChoices = (id: string, project?: string) => SettingChoice[] | string[] | Promise<SettingChoice[] | string[]>

export type { SettingChoice, SettingValue }
export type { AgentAnswer, AppSession, ChangedFile, JobEnd, LostJob, OldTestBatch, SessionCommand, SessionJob, ToolCaller, ToolContext, ToolDef, ToolMaker } from './session'
