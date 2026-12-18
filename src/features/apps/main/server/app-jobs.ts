import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { z } from 'zod'
import type { SessionInfo } from '@renshi/app-sdk'
import type { JobEnd, LostJob, OldTestBatch, SessionCommand, SessionJob } from '@renshi/app-sdk/server'
import type { JobAsk, JobCaller, SessionJobs } from '../../../../main/jobs/session-jobs'
import { containedPath, isArray, readJson, writeJsonAtomic } from '../../../../main/platform'
import type { FolderMarks } from '../../../../main/platform/folder-marks'
import type { WireContext } from './remote'

/**
 * What an app with `"session": true` does with the sessions its calls come from: `AppJobs`, one per running holder, kept
 * across its process' restarts, and a `SessionLink` per process. The child's word is checked here: it names a session
 * only by a `grant` main gave it with a call, its commands have their shape, their `log` stays in the app's own folders.
 */

/** A session as the apps' jobs need it (`AppsHost.session`). */
export interface AppHostSession {
  info(): Promise<SessionInfo>
  folder: string
  jobs: Pick<SessionJobs, 'start' | 'variables'>
  marks: Pick<FolderMarks, 'mark' | 'changedSince'>
  /** The test batches Renshi's built-in tests kept in it (`AppSession.oldTestBatches`). */
  oldTestBatches(output?: number): Promise<OldTestBatch[]>
}

/** Who calls a function of server.ts: a page (the user's own press), or an agent's chat with how its user is asked (`Chat.approveJob`). */
export type AppCaller = { kind: 'page' } | { kind: 'agent'; chat: string; approve(ask: JobAsk): Promise<boolean>; /** SDK 1.6: the user was asked before this call and allowed it. */ asked?: boolean }

/** What a call of server.ts comes with: its `ToolContext`, the last argument of the function. */
export interface AppCall {
  caller: AppCaller
  /** The id of the session it comes from: the frame's tab, the agent's chat. Never from the app. */
  session?: string
  signal?: AbortSignal
  /** In ms; `Infinity`: no limit until `signal` fires. One minute without. */
  timeout?: number
}

/** As long as the agents wait for a tool of a connector. */
export const TOOL_TIMEOUT = 900_000

/**
 * An agent's call of a function of server.ts (its tool, S2), for `callAppServer`: from its chat's session, a command it
 * runs asked of the user as `Chat.approveJob` asks (`toolName` names it on the card), stopped with the agent's turn.
 */
export function agentCall(
  chat: { id: string; sessionId: string; approveJob(toolName: string, ask: JobAsk, signal: AbortSignal): Promise<boolean> },
  toolName: string,
  signal: AbortSignal,
  asked = false
): AppCall {
  return {
    caller: { kind: 'agent', chat: chat.id, approve: (ask) => chat.approveJob(toolName, ask, signal), ...(asked && { asked }) },
    session: chat.sessionId,
    signal,
    timeout: TOOL_TIMEOUT
  }
}

/** What a holder's jobs need from the feature. */
export interface AppJobsHost {
  /** The holder (`appKey`). */
  key: string
  /** Its data folder. */
  data: string
  session(id: string): AppHostSession | undefined
  /** The app's own folder in that session's files, made. */
  filesDir(session: string): string
  /** Looks whether the app's database changed, for its pages. */
  look(): void
  /** It is Testing, which took over the built-in tests: it alone reads the batches they kept. */
  tookOverTests(): boolean
}

/** While a job runs its app writes what comes of it with no call Renshi would see: it looks this often. */
const LOOK_EVERY = 300
/** And for this long after the last one, while the app reads what it left. */
const LOOK_AFTER = 30_000

const plain = (max: number) => z.string().max(max).refine((text) => !text.includes('\0'), 'has a null character')
const COMMAND = z.object({
  command: plain(4_096).min(1),
  args: z.array(plain(1_000_000)).max(20_000).optional(),
  env: z.record(z.string().regex(/^[^=\0]+$/), plain(1_000_000)).optional(),
  environment: plain(200).optional(),
  cwd: plain(4_096).optional(),
  log: plain(4_096).optional(),
  key: plain(200).min(1).optional(),
  detached: z.boolean().optional(),
  title: plain(2_000).optional()
})
/** What a session's object may ask (`host-entry.ts` `sessionOf`). */
const SESSION_ASK = z.discriminatedUnion('op', [
  z.object({ op: z.literal('run'), command: COMMAND }),
  z.object({ op: z.literal('variables'), environment: plain(200).optional() }),
  z.object({ op: z.literal('mark') }),
  z.object({ op: z.literal('changedSince'), mark: z.string().max(200) }),
  z.object({ op: z.literal('oldTestBatches'), output: z.number().int().positive().optional() })
])

const isLost = (value: unknown): value is LostJob => z.object({ id: z.string(), session: z.string() }).safeParse(value).success

/** A title on one line of the approval card, nothing in it that could hide or turn its words. */
const oneLine = (text: string) => {
  const line = text.replace(/[\s\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').trim()
  return line.length > 300 ? `${line.slice(0, 299)}…` : line
}

/** A job that starts or runs. */
interface Running {
  link: SessionLink
  /** Its session and key: one at a time. */
  key?: string
  detached?: boolean
  job?: SessionJob
  /** Settles once it has ended, or did not start. */
  over: Promise<unknown>
}

export class AppJobs {
  readonly running = new Set<Running>()
  /**
   * The jobs whose end the app has not heard of, kept in its data folder: when its process or Renshi goes first, its next
   * start is told of them (`onJobsLost`).
   */
  private unheard: Map<string, LostJob>

  constructor(readonly host: AppJobsHost) {
    const saved = readJson<unknown[]>(this.file, { fallback: [], guard: isArray, cache: true })
    this.unheard = new Map(saved.filter(isLost).map((job) => [job.id, job]))
  }

  private get file() {
    return join(this.host.data, JOBS_FILE)
  }

  /** For a new process of the app. `settled`: one of its jobs ended. `confined`: the user did not let its code run commands. */
  link(confined: boolean, settled: () => void): SessionLink {
    return new SessionLink(this, confined, settled)
  }

  /** Whether anything but a `detached` job runs, or waits for its approval. */
  busy(): boolean {
    return [...this.running].some((r) => !r.detached)
  }

  /** Once none runs. */
  async idle(): Promise<void> {
    while (this.busy()) await Promise.all([...this.running].filter((r) => !r.detached).map((r) => r.over))
  }

  /** The jobs of the app's earlier processes it never heard the end of, once they have all ended. */
  async lost(): Promise<LostJob[]> {
    if (!this.unheard.size) return []
    await Promise.all([...this.running].map((r) => !r.detached && r.job?.done))
    return [...this.unheard.values()]
  }

  note(job: LostJob) {
    this.unheard.set(job.id, job)
    this.save()
  }

  heard(ids: string[]) {
    let some = false
    for (const id of ids) some = this.unheard.delete(id) || some
    if (some) this.save()
  }

  private save() {
    try {
      writeJsonAtomic(this.file, [...this.unheard.values()])
    } catch (err) {
      console.warn(`Could not note the jobs of ${this.host.key}:`, err)
    }
  }
}

/** In an app's data folder (never copied from a preview's). */
export const JOBS_FILE = 'jobs.json'

/** The sessions and jobs of one process of an app. */
export class SessionLink {
  /** What each grant given to this process stands for. */
  private grants = new Map<string, { session: string; by: JobCaller }>()
  /** The grant the pages' calls of a session share. */
  private pages = new Map<string, string>()
  private closed = false
  private looking?: NodeJS.Timeout

  constructor(
    private jobs: AppJobs,
    private confined: boolean,
    private settled: () => void
  ) {}

  private session(id: string): AppHostSession {
    const session = this.jobs.host.session(id)
    if (!session) throw new Error('That session no longer exists.')
    return session
  }

  /** The session of a call, as the child gets it. */
  async open({ session: id, caller }: AppCall & { session: string }): Promise<NonNullable<WireContext['session']>> {
    const session = this.session(id)
    const info = await session.info()
    return { ...info, folder: session.folder, filesDir: this.jobs.host.filesDir(id), grant: this.grant(id, caller) }
  }

  private grant(session: string, caller: AppCaller): string {
    const shared = caller.kind === 'page' ? this.pages.get(session) : undefined
    if (shared) return shared
    const grant = randomUUID()
    this.grants.set(grant, { session, by: caller.kind === 'page' ? 'allowed' : async (ask) => (await caller.approve(ask)) && !this.closed })
    if (caller.kind === 'page') this.pages.set(session, grant)
    return grant
  }

  /** A method of a session's object. `run` gives the job, the others their value. */
  async ask(grant: string, asked: unknown): Promise<{ value?: unknown; job?: SessionJob }> {
    const granted = this.grants.get(grant)
    if (!granted) throw new Error('That session no longer exists.')
    const parsed = SESSION_ASK.safeParse(asked)
    if (!parsed.success) throw new Error(`session: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'call'}: ${i.message}`).join('; ')}`)
    const ask = parsed.data
    const session = this.session(granted.session)
    switch (ask.op) {
      case 'run':
        this.allowed()
        return { job: await this.run(granted, session, ask.command) }
      case 'variables':
        this.allowed()
        return { value: session.jobs.variables(ask.environment).map(({ name, set }) => ({ name, set })) }
      case 'mark':
        return { value: await session.marks.mark() }
      case 'changedSince':
        return { value: await session.marks.changedSince(ask.mark) }
      case 'oldTestBatches':
        return { value: this.jobs.host.tookOverTests() ? await session.oldTestBatches(ask.output) : [] }
    }
  }

  /** The agent's own code, before the user's Allow: no command, and not even the variables' names. */
  private allowed() {
    if (this.confined) throw new Error('The user has not let this app run commands in its session yet: check_app asks them.')
  }

  private async run({ session: id, by }: { session: string; by: JobCaller }, session: AppHostSession, command: SessionCommand): Promise<SessionJob> {
    const { jobs } = this
    const key = command.key && JSON.stringify([id, command.key])
    if (key && [...jobs.running].some((r) => r.key === key)) throw new Error(`“${command.key}” is already running in this session. Stop it first.`)
    const title = oneLine(command.title || [command.command, ...(command.args ?? [])].join(' '))
    const log = command.log === undefined ? undefined : this.log(id, command.log)
    const start = session.jobs.start({ ...command, title, log, ...(key && { key: `${jobs.host.key}:${command.key}` }) }, by)
    const running: Running = { link: this, key, detached: command.detached, over: start.then((job) => job.done).catch(() => {}) }
    jobs.running.add(running)
    void running.over.then(() => {
      jobs.running.delete(running)
      this.settled()
    })
    this.settled()
    const job = await start
    running.job = job
    if (!command.detached) {
      jobs.note({ id: job.id, session: id, ...(command.key && { key: command.key }), ...(command.title && { title }) })
      if (this.closed) job.stop()
      else this.look()
    }
    return job
  }

  /** The job's end reached the app: nothing to tell its next start. */
  ended(job: SessionJob, tell: (end: JobEnd) => void) {
    void job.done.then((end) => {
      if (this.closed) return
      this.jobs.heard([job.id])
      tell(end)
    })
  }

  stop(id: string) {
    for (const r of this.jobs.running) if (r.link === this && r.job?.id === id) r.job.stop()
  }

  /** Whether a job of this process runs (not a `detached` one). */
  busy(): boolean {
    return [...this.jobs.running].some((r) => r.link === this && !r.detached)
  }

  /** The process is gone: its jobs stop, but a `detached` one. */
  close() {
    if (this.closed) return
    this.closed = true
    clearInterval(this.looking)
    this.grants.clear()
    for (const r of this.jobs.running) if (r.link === this && !r.detached) r.job?.stop()
  }

  /** A file for a command's output: in the app's `dataDir` or its `filesDir` of that session, wherever links lead. */
  private log(session: string, path: string): string {
    const { data, filesDir } = this.jobs.host
    const file = isAbsolute(path) ? [join(data, 'files'), filesDir(session)].map((root) => containedPath(root, path, { real: true })).find(Boolean) : undefined
    if (!file) throw new Error(`log: ${path} is not in dataDir or session.filesDir.`)
    mkdirSync(dirname(file), { recursive: true })
    return file
  }

  private look() {
    let until = Infinity
    clearInterval(this.looking)
    this.looking = setInterval(() => {
      this.jobs.host.look()
      if (this.busy()) until = Infinity
      else if (until === Infinity) until = Date.now() + LOOK_AFTER
      else if (Date.now() > until) clearInterval(this.looking)
    }, LOOK_EVERY)
    this.looking.unref()
  }
}
