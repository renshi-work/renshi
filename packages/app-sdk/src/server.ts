import type { DatabaseSync } from 'node:sqlite'
import type { ProjectInfo, RunResult, ServerNotifications, ServerSession, SqlParams } from './types'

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
  /** The app's own folder (its source). */
  readonly dir: string
  /** A folder for the files the installation keeps (created on first use). */
  readonly dataDir: string
}

export type { AgentAnswer, AppSession, ChangedFile, JobEnd, SessionCommand, SessionJob, ToolCaller, ToolContext, ToolDef } from './session'
