/**
 * The tests feature's process side: finding the project's Playwright CLI and starting it as a job of the session
 * (`nodePlaywright`). Everything else takes a `PlaywrightRunner`, so batches run in the tests against a fake process.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { SessionJob } from '@renshi/app-sdk/server'
import type { SessionJobs } from '../../../main/jobs/session-jobs'
import { isWindows } from '../../../main/platform'
import type { TestCatalog } from '../shared'
import { catalogOf, stripAnsi, type JsonReport } from './catalog'

/** A `playwright test` process running a batch. `stop()` first lets Playwright report the interrupted tests. */
export type TestProcess = Pick<SessionJob, 'done' | 'stop'>

/** What the tests feature runs Playwright with: in the session's folder `cwd`, with the session's variables. */
export interface PlaywrightRunner {
  /** The test cases of `config` (`playwright test --list`); throws with Playwright's output when it cannot list them. */
  list(cwd: string, config: string): Promise<TestCatalog>
  /** Starts `playwright <args>`, its output written to the file `log`; throws when Playwright is not installed there. */
  start(cwd: string, config: string, args: string[], opts: { env: Record<string, string>; log: string }): Promise<TestProcess>
  /** Opens a trace in Playwright's viewer (a window of its own). */
  showTrace(cwd: string, config: string, trace: string): Promise<void>
}

/** The Playwright CLI installed for the config: node_modules/.bin, from the config's folder up (a `.cmd` shim on Windows). */
function playwrightBin(cwd: string, config: string): string {
  let dir = dirname(resolve(cwd, config))
  for (;;) {
    const bin = join(dir, 'node_modules', '.bin', isWindows ? 'playwright.cmd' : 'playwright')
    if (existsSync(bin)) return bin
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  throw new Error(
    'Playwright is not installed in this folder. Install the dependencies (for example `pnpm install`), or add that to the project’s setup script in Settings so new sessions get them.'
  )
}

/** Variables every Playwright process gets besides the session's: CI=1 so listing and running agree on which tests exist. */
const PLAYWRIGHT_ENV = { CI: '1', FORCE_COLOR: '0', PLAYWRIGHT_HTML_OPEN: 'never' }

/** A listing that takes longer is stopped. */
const LIST_TIMEOUT_MS = 120_000

/**
 * Playwright as the user installed it in the project, run as the session's jobs. They never ask: the user pressed the
 * button, or the agent's tool asked before (`approveRun`, tools.ts).
 */
export function nodePlaywright(jobs: Pick<SessionJobs, 'start'>): PlaywrightRunner {
  return {
    /** The JSON goes to a file, never stdout: one stray console.log in the suite would corrupt it. */
    async list(cwd, config) {
      const out = join(tmpdir(), `renshi-list-${randomUUID()}.json`)
      const log = `${out}.log`
      try {
        const job = await jobs.start(
          {
            command: playwrightBin(cwd, config),
            args: ['test', '--list', `--config=${config}`, '--reporter=json'],
            env: { ...PLAYWRIGHT_ENV, PLAYWRIGHT_JSON_OUTPUT_FILE: out },
            log
          },
          'allowed'
        )
        const timer = setTimeout(() => job.stop(), LIST_TIMEOUT_MS)
        const end = await job.done.finally(() => clearTimeout(timer))
        try {
          if (end.stopped) throw new Error('stopped')
          return catalogOf(JSON.parse(readFileSync(out, 'utf8')) as JsonReport, cwd, config)
        } catch {
          const tail = stripAnsi(readFileSync(log, 'utf8').slice(-64 * 1024)).trim().split('\n').slice(-30).join('\n')
          throw new Error(`Playwright could not list the tests (${end.stopped ? 'it was stopped, or took too long' : `exit code ${end.code}`}).${tail ? `\n\n${tail}` : ''}`)
        }
      } finally {
        for (const file of [out, log]) rmSync(file, { force: true })
      }
    },

    start: async (cwd, config, args, { env, log }) => jobs.start({ command: playwrightBin(cwd, config), args, env: { ...env, ...PLAYWRIGHT_ENV }, log }, 'allowed'),

    async showTrace(cwd, config, trace) {
      await jobs.start({ command: playwrightBin(cwd, config), args: ['show-trace', trace], detached: true }, 'allowed')
    }
  }
}
