import type { SessionEnvironment, SessionInfo } from './types'

/**
 * SDK 1.5, experimental until the Testing app uses it: what an app with `"session": true` in its manifest gets of the
 * session a call comes from, and the tools an app writes for the agent (`renshi.mcp.<name>.tools`). Node only, as server.ts.
 */

/** A command an app has Renshi run in the session's folder, with the session's variables (they never reach the app). */
export interface SessionCommand {
  /** A program of the project (`npx`, `pnpm`, `node`), found on the user's PATH. Never a shell line. */
  command: string
  args?: string[]
  /** Added to the session's variables. */
  env?: Record<string, string>
  /** An environment of the project (`session.environments`' id), else the session's own. Another one is asked for. */
  environment?: string
  /** A folder inside the session's folder to run it in, relative to it. */
  cwd?: string
  /** A file of `dataDir` or `filesDir` its output is written to as it comes. */
  log?: string
  /** A second job with the key of one that runs in this session is refused. */
  key?: string
  /** It outlives the job (a viewer the user closes): not stopped with the app, and nothing waits for it. */
  detached?: boolean
  /** What the approval card says it does, in plain words: "Run 3 tests". */
  title?: string
}

/** How a job ended: its exit code, or why it never started or was cut off. */
export interface JobEnd {
  code: number | null
  /** Someone stopped it: `stop()`, the session's end, the app removed. */
  stopped?: boolean
  /** It could not start, or Renshi lost it. */
  error?: string
}

/**
 * A job stopped because the app's own process ended (a crash, a restart, Renshi closed): server.ts may export
 * `onJobsLost(jobs: LostJob[])`, called once when it starts again, before anything else.
 */
export interface LostJob {
  id: string
  /** The session it ran in. */
  session: string
  key?: string
  title?: string
}

export interface SessionJob {
  /** Renshi's id of it: what `onJobsLost` names. */
  readonly id: string
  readonly done: Promise<JobEnd>
  /** Ends it and what it started: first as Ctrl-C would, then for good. */
  stop(): void
}

/** A file that differs from a mark. */
export interface ChangedFile {
  /** Relative to the session's folder. */
  path: string
  status: 'added' | 'modified' | 'deleted' | 'renamed'
  /** Lines; undefined for a binary file. */
  added?: number
  removed?: number
}

/**
 * A test batch Renshi's built-in tests ran in the session before the Testing app took them over: kept by Renshi as it
 * was, read-only. Only Testing (`vqa/testing`) gets them (`AppSession.oldTestBatches`).
 */
export interface OldTestBatch {
  id: string
  /** 1, 2, 3… in the session. */
  number: number
  createdAt: number
  finishedAt?: number
  startedBy: 'person' | 'agent'
  status: 'running' | 'passed' | 'failed' | 'errored' | 'stopped'
  /** The Playwright config, relative to the session's folder. */
  config: string
  /** The environment's name. */
  environment?: string
  command: string
  /** False when the whole suite ran. */
  selected: boolean
  /** Why it stopped before or outside the tests. */
  error?: string
  /** Its folder in the session's files, absolute: its files are there, shown by the pages with `fileUrl`. */
  dir: string
  runs: {
    caseId: string
    title: string
    describes: string[]
    /** Relative to the session's folder. */
    file: string
    line: number
    status: 'pending' | 'running' | 'passed' | 'failed' | 'flaky' | 'skipped' | 'did-not-run'
    /** The last try in each Playwright project ('' when the config names none). */
    results: {
      project: string
      status: 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted'
      /** Playwright's verdict over the tries: `flaky` passed on a later one, `test.fail()` makes a failure `expected`. */
      outcome: 'expected' | 'unexpected' | 'flaky' | 'skipped'
      retry: number
      durationMs: number
      errors: { message: string; location?: { file: string; line: number; column: number } }[]
      /** `path` absolute, in `dir`. */
      attachments: { name: string; contentType: string; path: string }[]
    }[]
  }[]
  /** What Playwright printed, its last 512 KB: only on the batch `oldTestBatches` was asked the output of. */
  output?: string
}

/** The session a call comes from, as a tool and a server.ts function get it (the last argument of a function: its `context`). */
export interface AppSession extends SessionInfo {
  /** Its folder: a worktree, or the project's own. */
  readonly folder: string
  /**
   * A folder of the app's own in the session's files: deleted with the session, readable by its agents, shown by its
   * pages (`fileUrl`). server.ts and the commands it runs write there. It is reached through a link Renshi keeps (a
   * confined server.ts may write nowhere else): keep paths relative to it.
   */
  readonly filesDir: string
  /** Starts a command. Rejects when the user denies it, the key is taken, or the program is not found. */
  run(command: SessionCommand): Promise<SessionJob>
  /** The names of the variables a command would get there, and whether each has a value; never the values. */
  variables(environment?: string): Promise<{ name: string; set: boolean }[]>
  /** The folder as it is now, uncommitted files included. */
  mark(): Promise<string>
  /** What changed in the folder since a mark; undefined when the mark is gone. */
  changedSince(mark: string): Promise<ChangedFile[] | undefined>
  /**
   * The test batches Renshi kept in this session from before the Testing app (`OldTestBatch`); none for any other app.
   * `output`: the number of the one whose output comes too.
   */
  oldTestBatches(output?: number): Promise<OldTestBatch[]>
}

/** Who called: a page of the app, or an agent through one of the app's servers. */
export type ToolCaller = { kind: 'page' } | { kind: 'agent'; chat: string }

export interface ToolContext {
  /** With `"session": true`; undefined from the sidebar, and in a session not started yet (no message sent). */
  session?: AppSession
  caller: ToolCaller
  /** The agent's turn was stopped, the page is gone, or the call went over its time. */
  signal: AbortSignal
  /** SDK 1.6: the user was asked before this agent's call and allowed it (always so for `asks: 'always'`). */
  asked?: boolean
}

/** What the agent gets of an answer; `files` and `open` are for the person only. */
export interface AgentAnswer {
  text: string
  /** Files of `dataDir` or `filesDir` the agent sees as pictures. */
  images?: string[]
  /** Files of `dataDir` or `filesDir` shown in the opened row of the chat: pictures and videos drawn, the others named. */
  files?: { path: string; name?: string }[]
  /** A page of the app the row's button opens in the session: its label and its path. */
  open?: { label: string; path: string }
}

/**
 * A tool of the app's own server (`renshi.mcp.<name>.tools`: each named export of that module made with `tool()`), the
 * same function for its pages (`mcp.<name>.<tool>(input)` of `@renshi/app`) and the agents. `input`: a zod object
 * (`import { z } from 'zod'`, given by Renshi); Renshi checks the arguments against it before `run`, and the agents see it
 * as the tool's JSON schema. `Result` is what `run` gives: the page gets it as it is (JSON).
 */
export interface ToolDef<Input extends { _output: unknown } = { _output: unknown }, Result = unknown> {
  description: string
  /** Its name for people; without it, the export's name in plain words. */
  title?: string
  input: Input
  /** It changes nothing. */
  readOnly?: boolean
  /**
   * When the user is asked before an agent's call (they can change it in the app's Tools tab): `never`, `each` call, or
   * `command`, only when it runs the project's code (`session.run`), once after an agent changed files. Without it,
   * `never` for a `readOnly` tool, else `each`. A page's call never asks: the user pressed it. SDK 1.6: `always`, each
   * call even in Full access, and the user cannot change it (sending an email).
   */
  asks?: 'never' | 'each' | 'command' | 'always'
  /**
   * SDK 1.6: a page of the app (a route without params: `/agent/review`) that shows the call in the chat, drawn by the
   * app's own frame; it reads the call with `useToolCall`.
   */
  page?: `/${string}`
  /**
   * SDK 1.6: who may call it: the agent (`model`), the app's pages (`app`). Both by default; a tool for `app` alone is
   * never listed to the agent (the buttons of its page).
   */
  visibility?: ('model' | 'app')[]
  /** SDK 1.6: what it gives the agent is someone else's words (an email): Renshi fences it as untrusted. */
  untrusted?: true
  run(input: Input['_output'], context: ToolContext): Promise<Result> | Result
  /** What the agent reads of the result; without it, the result as JSON. */
  forAgent?(result: Awaited<Result>): AgentAnswer | Promise<AgentAnswer>
}

/** `tool()` of `@renshi/server`: a tool the app's own server exports, as it was given. */
export type ToolMaker = <Input extends { _output: unknown }, Result>(def: ToolDef<Input, Result>) => ToolDef<Input, Result>

/** What a page passes to a tool: zod's input type of its `input`. */
type ToolInput<Input> = Input extends { _input: infer In } ? In : Input extends { _output: infer Out } ? Out : never

/** A module of tools as a page calls them: each `tool()` export, its input in, its result out. */
export type ToolCalls<Module> = {
  readonly [Name in keyof Module as Module[Name] extends ToolDef<infer _I, infer _R> ? Name : never]: Module[Name] extends ToolDef<infer Input, infer Result>
    ? (input: ToolInput<Input>) => Promise<Awaited<Result>>
    : never
}

/**
 * The app's own servers as its pages call them, typed when the app names their modules:
 * `declare module '@renshi/app-sdk' { interface AppMcpServers { tests: typeof import('./mcp/tests') } }`.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled by each app
export interface AppMcpServers {}

/** `mcp` of `@renshi/app`: `await mcp.tests.run_tests({ all: true })`. */
export type AppMcp = { readonly [Server in keyof AppMcpServers]: ToolCalls<AppMcpServers[Server]> } & {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a server the app did not name in AppMcpServers
  readonly [server: string]: { readonly [tool: string]: (input?: object) => Promise<any> }
}

export type { SessionEnvironment, SessionInfo }
