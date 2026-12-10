/**
 * The tests feature's process side: finding the project's Playwright CLI and starting it (`nodePlaywright`). Everything
 * else takes a `PlaywrightRunner`, so batches run in the tests against a fake process.
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { Writable } from 'node:stream'
import { adoptUserPath, cmdShimTarget, findOnPath, groupSpawn, isWindows, killGroup, spawnable, type Spawnable } from '../../../main/platform'
import type { TestCatalog } from '../shared'
import { catalogOf, stripAnsi, type JsonReport } from './catalog'

/** A `playwright test` process running a batch. */
export interface TestProcess {
  /** Sends its output (stdout and stderr) to `log`, which it never ends. */
  pipe(log: Writable): void
  onError(listener: (error: Error) => void): void
  /** It ended (`code` null when killed). */
  onClose(listener: (code: number | null) => void): void
  /** Stops it gracefully (Playwright reports the interrupted tests), then for good; nothing once it ended. */
  stop(): void
}

/** What the tests feature runs Playwright with. */
export interface PlaywrightRunner {
  /** The test cases of `config` in `cwd` (`playwright test --list`); throws with Playwright's output when it cannot list them. */
  list(cwd: string, config: string, env: Record<string, string>): Promise<TestCatalog>
  /** Starts `playwright <args>` in `cwd`; throws when Playwright is not installed there. */
  start(cwd: string, config: string, args: string[], env: Record<string, string>): Promise<TestProcess>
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

/**
 * How to start Playwright with `args`. On Windows the `.bin` entry is a `.cmd` shim, so the
 * script it points to runs with node directly: no cmd.exe quoting of the `^…$` filters, and no
 * 8191-character line limit on a long selection. Falls back to the shim through cmd.exe.
 */
async function playwright(cwd: string, config: string, args: string[]): Promise<Spawnable> {
  await adoptUserPath()
  const bin = playwrightBin(cwd, config)
  if (isWindows) {
    const script = cmdShimTarget(bin)
    const node = script && /\.[cm]?js$/i.test(script) ? await findOnPath('node') : undefined
    if (script && node) return { command: node, args: [script, ...args] }
  }
  return spawnable(bin, args)
}

/** Variables every Playwright process gets: CI=1 so listing and running agree on which tests exist. */
const playwrightEnv = (env: Record<string, string>, extra: Record<string, string> = {}) => ({
  ...env,
  CI: '1',
  FORCE_COLOR: '0',
  PLAYWRIGHT_HTML_OPEN: 'never',
  ...extra
})

function run(cmd: Spawnable, cwd: string, env: Record<string, string>, timeoutMs: number) {
  return new Promise<{ code: number | null; output: string }>((done) => {
    const child = groupSpawn(cmd.command, cmd.args, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      windowsVerbatimArguments: cmd.windowsVerbatimArguments
    })
    let output = ''
    const collect = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-64 * 1024)
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)
    const timer = setTimeout(() => killGroup(child, 'SIGKILL'), timeoutMs)
    child.on('error', (err) => {
      clearTimeout(timer)
      done({ code: -1, output: output + err.message })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      done({ code, output })
    })
  })
}

/** Playwright as the user installed it in the project, run with Node's child_process. */
export const nodePlaywright: PlaywrightRunner = {
  /** The JSON goes to a file, never stdout: one stray console.log in the suite would corrupt it. */
  async list(cwd, config, env) {
    const command = await playwright(cwd, config, ['test', '--list', `--config=${config}`, '--reporter=json'])
    const out = join(tmpdir(), `renshi-list-${randomUUID()}.json`)
    try {
      const { code, output } = await run(command, cwd, playwrightEnv(env, { PLAYWRIGHT_JSON_OUTPUT_FILE: out }), 120_000)
      let report: JsonReport
      try {
        report = JSON.parse(readFileSync(out, 'utf8')) as JsonReport
      } catch {
        const tail = stripAnsi(output).trim().split('\n').slice(-30).join('\n')
        throw new Error(`Playwright could not list the tests (exit code ${code}).${tail ? `\n\n${tail}` : ''}`)
      }
      return catalogOf(report, cwd, config)
    } finally {
      rmSync(out, { force: true })
    }
  },

  async start(cwd, config, args, env) {
    const command = await playwright(cwd, config, args)
    // Its own process group, so Stop reaches the workers, their browsers and a webServer it started.
    const child = groupSpawn(command.command, command.args, {
      cwd,
      env: playwrightEnv(env),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      windowsVerbatimArguments: command.windowsVerbatimArguments
    })
    return {
      pipe(log) {
        child.stdout?.pipe(log, { end: false })
        child.stderr?.pipe(log, { end: false })
      },
      onError: (listener) => void child.on('error', listener),
      onClose: (listener) => void child.on('close', listener),
      // SIGINT to the group, as Ctrl-C would (Playwright winds its workers down), then SIGKILL to what is left after
      // 5 s. Windows has no SIGINT to send another process: there the process tree ends at once.
      stop() {
        if (child.exitCode !== null || child.signalCode !== null) return
        if (isWindows) return killGroup(child)
        killGroup(child, 'SIGINT')
        setTimeout(() => killGroup(child, 'SIGKILL'), 5000)
      }
    }
  },

  async showTrace(cwd, config, trace) {
    const command = await playwright(cwd, config, ['show-trace', trace])
    const child = spawn(command.command, command.args, {
      cwd,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      windowsVerbatimArguments: command.windowsVerbatimArguments
    })
    child.on('error', () => {})
    child.unref()
  }
}
