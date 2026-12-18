import type { AppAccountInfo, ServerSession, SessionInfo } from '@renshi/app-sdk'
import type { JobEnd, MailConnectionOptions, MailServers, ToolCaller } from '@renshi/app-sdk/server'
import type { Hint, MissingHint } from 'drizzle-kit/payload/sqlite'
import type { AppFetchRequest, AppFetchResponse, AppSettingDef, AppSettingValues } from '../../shared'
import type { Project } from '../../../../shared/core/projects'

/**
 * The wire between main and an app's server host (`host-entry.ts`, a child process): the messages, and the exports
 * of server.ts as data, every function replaced by `{ $fn: path }` (`describeExports`) and rebuilt in main as an async
 * function calling the child (`remoteExports`). What crosses is structured-cloned (`serialization: 'advanced'`); a
 * call's result is JSON, as `callServer` has always made it.
 */

/** Where a function sits in the exports: `['background', 'run']`, `['notificationActions', 0, 'run']`. */
export type ExportPath = (string | number)[]

export interface FnRef {
  $fn: ExportPath
}

/** How much the child may do beyond Node itself: see process.ts `hostFlags`. */
export type ServerTier = 'confined' | 'files' | 'system'

/** What server.ts reads with `projects()`, `sessions()` and `setting()`: main pushes them on change. */
export interface ServerLists {
  /** The settings Renshi draws for the app: what it declares, and what was chosen (`setting()`). */
  settings?: { fields: AppSettingDef[]; values?: AppSettingValues }
  projects: Project[]
  sessions: ServerSession[]
  /** SDK 1.6: the installation's accounts (`accounts()`), never a secret. */
  accounts?: AppAccountInfo[]
}

/** What the host needs to run one app's server.ts. */
export interface HostConfig {
  tier: ServerTier
  /** server.ts bundled for Node (CommonJS). */
  code: string
  /** The app's folder (`dir` of `@renshi/server`). */
  dir: string
  /** The package.json of its installed packages, for `createRequire`. */
  packages?: string
  /** The holder's data folder: `data.sqlite`, `files/`. */
  data: string
  lists: ServerLists
  /** Loopback ports app code may not connect to (Renshi's own). */
  refusedPorts: number[]
  /** A preview: unix sockets, named pipes and UDP refused too. */
  noLocalSockets: boolean
  /** A preview below `system`: what its confinement refuses is told to main (`refused`), for check_app's question. */
  reportRefusals: boolean
}

/**
 * What a preview's confinement refused: what the code tried, so check_app can ask the user once
 * (`server/needs.ts` words it). `detail`: the command, file or socket, when known.
 */
export interface Refusal {
  power: 'commands' | 'read' | 'write' | 'workers' | 'addons' | 'wasi' | 'inspector' | 'databases' | 'sockets' | 'udp' | 'network'
  detail?: string
}

export interface WireError {
  message: string
  name?: string
  code?: string
  /** Where it was thrown in server.ts: what the agent reads in check_app, as when it ran in main. */
  stack?: string
  /** Node's permission model refused it: which permission (`FileSystemRead`…) and on what. */
  permission?: string
  resource?: string
}

/** Who called, and from which session: the host makes server.ts's `ToolContext` of it. */
export interface WireContext {
  caller: ToolCaller
  /** SDK 1.6: the user was asked before this agent's call and allowed it (`ToolContext.asked`). */
  asked?: boolean
  /** `grant`: how the child names this session back to main, which alone knows what it stands for (`app-jobs.ts`). */
  session?: SessionInfo & { grant: string; folder: string; filesDir: string }
}

/** The path of a call that runs a tool of the app's own servers: `[TOOL_CALL, server, name]`, its input the one argument. */
export const TOOL_CALL = '$tool'
/** The export of the bundle that holds the modules of the app's own servers, by server (`build/compile.ts` writes it). */
export const MCP_EXPORT = '__renshiMcp'

/** One tool of an app's own server, as the child lists it: what the agents see of it. */
export interface ListedTool {
  name: string
  title?: string
  description: string
  readOnly?: boolean
  asks: 'never' | 'each' | 'command' | 'always'
  /** Its `input` as JSON Schema. */
  inputSchema: Record<string, unknown>
  /** SDK 1.6: the app's page that shows its call in the chat (`ToolDef.page`). */
  page?: `/${string}`
  /** SDK 1.6: who may call it; both when unset. A tool for `app` alone is never listed to the agent. */
  visibility?: ('model' | 'app')[]
  /** SDK 1.6: what it gives the agent is fenced as untrusted. */
  untrusted?: true
}

/** An own server's tools, and what is wrong in its module (check_app says it). */
export interface ToolListing {
  tools: ListedTool[]
  problems: string[]
}

/**
 * What a tool's call gives: the data to a page, the answer to an agent; with it the data too when the tool has a page
 * that shows the call in the chat (SDK 1.6, `ToolDef.page`).
 */
export type ToolOutcome = { data: unknown } | { answer: unknown; data?: unknown }

/** Main to the host. */
export type ToHost =
  | { type: 'load'; config: HostConfig }
  | { type: 'call'; id: number; path: ExportPath; args: unknown[]; context?: WireContext }
  /** The call's `signal` fires. */
  | { type: 'abort'; id: number }
  /** To `session`: its value, or the id of the job it started. */
  | { type: 'answered'; id: number; value?: unknown; job?: string; error?: WireError }
  | { type: 'job-ended'; job: string; end: JobEnd }
  /** Does it still answer? */
  | { type: 'ping' }
  | { type: 'fetched'; id: number; res?: AppFetchResponse; error?: WireError }
  | { type: 'lists'; lists: ServerLists }
  | { type: 'ports'; ports: number[] }
  /** A mail connection signed in (`start`: its greeting and what followed), or why not. */
  | { type: 'mail-opened'; id: number; start?: Uint8Array; secure?: boolean; user?: string; server?: string; error?: WireError }
  | { type: 'mail-data'; id: number; chunk: Uint8Array }
  /** The server ended it (`error`: it failed). */
  | { type: 'mail-closed'; id: number; error?: WireError }
  | { type: 'mail-servers'; id: number; servers?: MailServers; error?: WireError }

/** The host to main. */
export type FromHost =
  /** Started; `confined` = Node's permission model is on. */
  | { type: 'ready'; confined: boolean }
  /** `tools`: the app's own servers' tools, by server. */
  | { type: 'loaded'; exports: unknown; tools: Record<string, ToolListing> }
  | { type: 'load-failed'; error: WireError }
  | { type: 'result'; id: number; value: unknown }
  | { type: 'failed'; id: number; error: WireError }
  | { type: 'fetch'; id: number; req: AppFetchRequest }
  /** A method of a session's object (`ask`, checked in main: `SESSION_ASK`), for the session its `grant` stands for. */
  | { type: 'session'; id: number; grant: string; ask: unknown }
  | { type: 'stop-job'; job: string }
  | { type: 'pong' }
  /** `call`: the call it was sent during (main runs it in that call's async context, as when server.ts ran there). */
  | { type: 'notify'; method: 'sync' | 'send'; value: unknown; call?: number }
  /** Its confinement refused something (`HostConfig.reportRefusals`), whether or not server.ts caught the error. */
  | { type: 'refused'; refusal: Refusal }
  /** `mailConnection`: main opens and signs in, then relays the bytes (`mail.ts`). */
  | { type: 'mail-open'; id: number; req: MailConnectionOptions }
  | { type: 'mail-write'; id: number; chunk: Uint8Array }
  /** server.ts ended its side, or dropped the connection. */
  | { type: 'mail-end'; id: number }
  | { type: 'mail-close'; id: number }
  | { type: 'find-mail-servers'; id: number; address: string }

/** schema.ts for Drizzle Kit (`schema-entry.ts`, a one-shot child): what it gets. */
export interface SchemaInput {
  /** schema.ts bundled as CommonJS. */
  code: string
  /** The snapshot of the latest migration; none before the first one. */
  previous?: { id: string }
  /** What Renshi was told was renamed, or is new. */
  hints: Hint[]
}

/** What Drizzle Kit made of it: the statements and snapshot, the renames it needs told, or why it refused. */
export type SchemaOutput = { statements: string[]; snapshot: unknown } | { missing: readonly MissingHint[] } | { error: string }

/** The schema child and main. */
export type ToSchemaHost = { type: 'schema'; input: SchemaInput }
export type FromSchemaHost = { type: 'ready'; confined: boolean } | { type: 'schema-done'; output: SchemaOutput }

export const isFnRef = (value: unknown): value is FnRef =>
  !!value && typeof value === 'object' && Object.keys(value).length === 1 && Array.isArray((value as FnRef).$fn)

/** Kinds structured clone copies as they are. */
const CLONED = [Date, RegExp, Map, Set, ArrayBuffer, Error]

/** An object's keys as a module's reader sees them: own enumerable ones, and the methods of a class instance. */
function keysOf(value: object): string[] {
  const keys = new Set(Object.keys(value))
  for (let proto = Object.getPrototypeOf(value); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name === 'constructor') continue
      const found = Object.getOwnPropertyDescriptor(proto, name)
      if (typeof found?.value === 'function') keys.add(name)
    }
  }
  return [...keys]
}

/** server.ts's exports as data: functions become `{ $fn: path }`; what cannot cross (a cycle, a symbol) is left out. */
export function describeExports(value: unknown, path: ExportPath = [], seen = new Set<object>()): unknown {
  if (typeof value === 'function') return { $fn: path } satisfies FnRef
  if (typeof value === 'symbol') return undefined
  if (value === null || typeof value !== 'object') return value
  if (seen.has(value)) return undefined
  if (ArrayBuffer.isView(value) || CLONED.some((kind) => value instanceof kind)) return value
  seen.add(value)
  try {
    if (Array.isArray(value)) return value.map((item, i) => describeExports(item, [...path, i], seen))
    const out: Record<string, unknown> = {}
    for (const key of keysOf(value)) {
      const item = describeExports((value as Record<string, unknown>)[key], [...path, key], seen)
      if (item !== undefined) out[key] = item
    }
    return out
  } finally {
    seen.delete(value)
  }
}

/** The function at `path` in the exports, with the object it hangs from (its `this`, as when main called it in place). */
export function exportAt(exports: unknown, path: ExportPath): { fn: unknown; self: unknown } {
  let self: unknown
  let at: unknown = exports
  for (const key of path) {
    self = at
    at = at != null && typeof at === 'object' ? (at as Record<string | number, unknown>)[key] : undefined
  }
  return { fn: at, self }
}

/** The exports again, each `{ $fn }` an async function calling the host: callers read and call them as before. */
export function remoteExports(described: unknown, call: (path: ExportPath, args: unknown[]) => Promise<unknown>): Record<string, unknown> {
  const rebuild = (value: unknown): unknown => {
    if (isFnRef(value)) {
      const path = value.$fn
      return (...args: unknown[]) => call(path, args)
    }
    if (Array.isArray(value)) return value.map(rebuild)
    if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rebuild(item)]))
    }
    return value
  }
  const root = rebuild(described)
  return root && typeof root === 'object' && !Array.isArray(root) ? (root as Record<string, unknown>) : {}
}

export function toWireError(err: unknown): WireError {
  if (err instanceof Error) {
    const { code, permission, resource } = err as NodeJS.ErrnoException & { permission?: unknown; resource?: unknown }
    return {
      message: err.message,
      name: err.name,
      ...(typeof code === 'string' && { code }),
      ...(typeof err.stack === 'string' && { stack: err.stack }),
      ...(typeof permission === 'string' && { permission }),
      ...(typeof resource === 'string' && resource && { resource })
    }
  }
  return { message: String(err) }
}

const PERMISSIONS: Record<string, Refusal['power']> = {
  FileSystemRead: 'read',
  FileSystemWrite: 'write',
  ChildProcess: 'commands',
  WorkerThreads: 'workers',
  WASI: 'wasi',
  Inspector: 'inspector'
}

/** What Node's permission model refused, from an error that crossed (a call or a load that failed); undefined for any other. */
export function refusalOf(error: WireError): Refusal | undefined {
  if (error.code === 'ERR_DLOPEN_DISABLED') return { power: 'addons' }
  const power = error.code === 'ERR_ACCESS_DENIED' && error.permission ? PERMISSIONS[error.permission] : undefined
  return power && { power, ...(error.resource && { detail: error.resource }) }
}

export function fromWireError(wire: WireError): Error {
  const err = new Error(wire.message)
  if (wire.name) err.name = wire.name
  if (wire.code) (err as NodeJS.ErrnoException).code = wire.code
  if (wire.stack) err.stack = wire.stack
  return err
}

/** What a call answers: JSON, as `callServer` makes it (`undefined` stays). */
export const asJson = (value: unknown): unknown => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)))

/** `fetch(input, init)` of `@renshi/server` as the request main fills and sends (`appFetch`). */
export function appFetchRequest(input: string | URL, init: RequestInit = {}): AppFetchRequest {
  const headers: Record<string, string> = {}
  new Headers(init.headers).forEach((value, name) => (headers[name] = value))
  return {
    url: String(input),
    method: init.method,
    headers,
    body: typeof init.body === 'string' ? init.body : init.body == null ? undefined : JSON.stringify(init.body)
  }
}

/** Main's answer as the `Response` server.ts reads. */
export function fetchResponse(res: AppFetchResponse): Response {
  const empty = res.status === 204 || res.status === 205 || res.status === 304
  return new Response(empty ? null : res.body, { status: res.status, statusText: res.statusText, headers: res.headers })
}
