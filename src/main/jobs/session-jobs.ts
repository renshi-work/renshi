import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, existsSync, openSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import type { JobEnd, SessionCommand, SessionJob } from '@renshi/app-sdk/server'
import { errorMessage } from '../../shared/core/errors'
import { adoptUserPath, containedPath, findOnPath, groupRuns, groupSpawn, isFile, isWindows, killGroup, killGroupLater, programSpawn } from '../platform'

/** What a session's jobs need from the session. */
export interface JobsHost {
  /** The session's folder. */
  cwd(): string
  /** The id of the environment the session runs against; unset for one from before environments. */
  environment(): string | undefined
  /** The name of an environment of the project, by its id; undefined when there is none. */
  environmentName(id: string): string | undefined
  /** Everything a command gets on that environment: the user's variables and Renshi's own (`agentEnv`). */
  env(environment: string | undefined): Record<string, string>
  /** The same variables, by name: never their values. */
  variables(environment: string | undefined): { name: string; set: boolean }[]
}

/** What the user is asked before an agent's call runs a command. */
export interface JobAsk {
  /** What it does, on one line: "Run 3 tests", else the command itself. */
  title: string
  /** Set when it runs on another environment than the session's. */
  environment?: { id: string; name: string }
}

/**
 * Who starts a job. An agent's call brings how the user is asked (`Chat.approveJob`), which decides whether anything
 * starts. `allowed`: the user pressed the button, or allowed this very run already (`Chat.approveProjectCode`).
 */
export type JobCaller = 'allowed' | ((ask: JobAsk) => Promise<boolean>)

/** The user said no to an agent's command. */
export class JobDenied extends Error {
  constructor(title: string) {
    super(`The user declined: ${title}. Do not retry.`)
    this.name = 'JobDenied'
  }
}

/** From `stop()` (as Ctrl-C would) to ending what is left for good. */
const GRACE_MS = 5000

/** One command started, with everything it starts (its process group; on Windows its process tree). */
class Job implements SessionJob {
  readonly id = randomUUID()
  /** Rejects when the program could not be started. */
  readonly started: Promise<void>
  readonly done: Promise<JobEnd>
  private stopping = false
  private ended = false
  private killTimer?: NodeJS.Timeout

  constructor(private child: ChildProcess) {
    this.started = new Promise((started, failed) => child.once('spawn', started).once('error', failed))
    this.done = new Promise((done) => {
      child.once('exit', (code) => void this.finish(code).then(done))
      // Once it runs, an error is only a signal that could not be sent.
      child.on('error', (err) => child.pid === undefined && done({ code: null, error: err.message }))
    })
  }

  /** Again while it winds down: a second Ctrl-C. */
  stop() {
    if (this.ended) return
    this.stopping = true
    if (isWindows) return killGroup(this.child)
    killGroup(this.child, 'SIGINT')
    this.killTimer ??= setTimeout(() => killGroup(this.child, 'SIGKILL'), GRACE_MS)
  }

  /** Renshi may be gone before the timer above: what ignores the stop still ends. */
  stopForGood() {
    if (!this.stopping) this.stop()
    killGroupLater(this.child, GRACE_MS / 1000)
  }

  /** A stopped job ends once everything it started has: its leader can go first (a script runner, a shell). */
  private async finish(code: number | null): Promise<JobEnd> {
    const giveUp = Date.now() + GRACE_MS + 1000
    while (this.stopping && groupRuns(this.child) && Date.now() < giveUp) await new Promise((next) => setTimeout(next, 50))
    this.ended = true
    clearTimeout(this.killTimer)
    return { code, ...(this.stopping && { stopped: true }) }
  }
}

/**
 * The commands Renshi runs for a session (`session.jobs`), in its folder and with its variables, which the caller never
 * sees. A session slice: deleting the session or quitting stops them, whatever they do with the signal.
 */
export class SessionJobs {
  /** The jobs that run, those that outlive the session (`detached`) left out. */
  private running = new Set<Job>()
  /** The jobs' keys taken: one job of a key at a time. */
  private keys = new Set<string>()
  private disposed = false

  constructor(private host: JobsHost) {}

  /** Starts a command. `log`: an absolute path its caller checked. Rejects, with nothing started, when it cannot or may not run. */
  async start(command: SessionCommand, by: JobCaller): Promise<SessionJob> {
    const { key, args = [], detached } = command
    this.checkKey(key)
    const cwd = command.cwd ? containedPath(this.host.cwd(), command.cwd, { real: true, allowRoot: true }) : this.host.cwd()
    if (!cwd) throw new Error(`${command.cwd} is outside the session’s folder.`)
    if (!existsSync(cwd)) throw new Error(`The folder ${cwd} does not exist.`)
    // The one the user is asked about is the one it runs on, whatever the session changes to meanwhile.
    const { id: environment, other } = this.environment(command.environment)
    const program = await this.find(command.command, cwd)
    if (by !== 'allowed') {
      const title = (command.title ?? [command.command, ...args].join(' ')).replace(/\s+/g, ' ').trim()
      const allowed = typeof by === 'function' && (await by({ title, ...(other && { environment: other }) }))
      if (allowed !== true) throw new JobDenied(title)
    }
    const { command: file, args: argv, windowsVerbatimArguments } = await programSpawn(program, args)
    // Checked again after the waits, the user's answer among them; none from here to the process.
    this.checkKey(key)
    if (environment !== undefined) this.environment(environment)
    if (this.disposed) throw new Error('The session is closed.')
    // A file rather than a pipe: what it printed is all there when it ends, whatever it left running, also without Renshi.
    const log = command.log ? openSync(command.log, 'w') : undefined
    let child: ChildProcess
    try {
      child = (detached ? spawn : groupSpawn)(file, argv, {
        cwd,
        env: { ...this.host.env(environment), ...command.env },
        stdio: ['ignore', log ?? 'ignore', log ?? 'ignore'],
        // (`groupSpawn` decides by itself.)
        detached: true,
        windowsHide: true,
        windowsVerbatimArguments
      })
    } finally {
      if (log !== undefined) closeSync(log)
    }
    const job = new Job(child)
    if (key) this.keys.add(key)
    if (detached) child.unref()
    else this.running.add(job)
    void job.done.then(() => {
      if (key) this.keys.delete(key)
      this.running.delete(job)
    })
    await job.started.catch((err: unknown) => {
      throw new Error(`${command.command} could not start: ${errorMessage(err)}`)
    })
    return job
  }

  /** The names of the variables a command would get there (the session's own environment without one), and whether each has a value. */
  variables(environment?: string): { name: string; set: boolean }[] {
    return this.host.variables(this.environment(environment).id)
  }

  /** Once every job ended (the session is deleted: its folder goes next). */
  async ended(): Promise<void> {
    await Promise.all([...this.running].map((job) => job.done))
  }

  /** The session is deleted or the app quits. */
  dispose() {
    this.disposed = true
    for (const job of this.running) job.stopForGood()
  }

  private checkKey(key: string | undefined) {
    if (key && this.keys.has(key)) throw new Error(`“${key}” is already running in this session. Stop it first.`)
  }

  /** Where a command runs; `other` when that is not the session's own environment. */
  private environment(id: string | undefined): { id: string | undefined; other?: { id: string; name: string } } {
    const own = this.host.environment()
    if (id === undefined || id === own) return { id: own }
    const name = this.host.environmentName(id)
    if (name === undefined) throw new Error('That environment no longer exists.')
    return { id, other: { id, name } }
  }

  /** A program on the user's PATH, or by its path (a relative one is of `cwd`). */
  private async find(command: string, cwd: string): Promise<string> {
    // For what the command starts too: its variables hold the PATH.
    await adoptUserPath()
    const byPath = isAbsolute(command) || /[\\/]/.test(command)
    const path = byPath ? resolve(cwd, command) : await findOnPath(command)
    if (!path || (byPath && !isFile(path))) throw new Error(byPath ? `${command} was not found, or is not a program.` : `${command} was not found on your PATH. Install it, or check its name.`)
    return path
  }
}
