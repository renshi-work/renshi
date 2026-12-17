import type { SessionEnvironment, SessionInfo } from './types'

/**
 * SDK 1.3, experimental until the Testing app uses it: what an app with `"session": true` in its manifest gets of the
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
}

/** Who called: a page of the app, or an agent through one of the app's servers. */
export type ToolCaller = { kind: 'page' } | { kind: 'agent'; chat: string }

export interface ToolContext {
  /** With `"session": true`; undefined from the sidebar, and in a session not started yet (no message sent). */
  session?: AppSession
  caller: ToolCaller
  /** The agent's turn was stopped, the page is gone, or the call went over its time. */
  signal: AbortSignal
}

/** What the agent gets of an answer; `files` and `open` are for the person only. */
export interface AgentAnswer {
  text: string
  /** Files of `dataDir` or `filesDir` the agent sees as pictures. */
  images?: string[]
  /** Files shown in the opened row of the chat. */
  files?: { path: string; name?: string }[]
  /** A page of the app the row opens: its label and its path. */
  open?: { label: string; path: string }
}

/** `input`: a zod object, given by Renshi. `Parsed` is what `run` gets. */
export interface ToolDef<Input extends { _output: unknown } = { _output: unknown }, Result = unknown> {
  description: string
  /** Its name for people; without it, the export's name in plain words. */
  title?: string
  input: Input
  /** It changes nothing. */
  readOnly?: boolean
  /** When the user is asked before an agent's call: `command` = only by `session.run`, after an agent changed files. */
  asks?: 'never' | 'each' | 'command'
  run(input: Input['_output'], context: ToolContext): Promise<Result> | Result
  /** What the agent reads of the result; without it, the result as JSON. */
  forAgent?(result: Awaited<Result>): AgentAnswer | Promise<AgentAnswer>
}

export type { SessionEnvironment, SessionInfo }
