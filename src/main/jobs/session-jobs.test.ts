import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { SessionCommand } from '@renshi/app-sdk/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isWindows } from '../platform'
import { JobDenied, SessionJobs, type JobAsk, type JobsHost } from './session-jobs'

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('SessionJobs', () => {
  let root: string
  let jobs: SessionJobs
  /** The session's own environment: the user can change it meanwhile. */
  let own = 'staging'
  const names: Record<string, string> = { staging: 'Staging', production: 'Production' }
  const host: JobsHost = {
    cwd: () => root,
    environment: () => own,
    environmentName: (id) => names[id],
    env: (id) => ({ PATH: process.env.PATH ?? '', SITE: `https://${id}.test` }),
    variables: (id) => [{ name: 'SITE', set: true }, { name: 'TOKEN', set: id === 'production' }]
  }
  const log = () => join(root, 'job.log')
  const output = () => readFileSync(log(), 'utf8')
  /** A job running `code` with node. */
  const node = (code: string, more: Partial<SessionCommand> = {}): SessionCommand => ({ command: 'node', args: ['-e', code], log: log(), ...more })
  const IDLE = 'setInterval(() => {}, 1000)'

  beforeEach(() => {
    own = 'staging'
    root = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-jobs-')))
    jobs = new SessionJobs(host)
  })
  afterEach(async () => {
    jobs.dispose()
    await jobs.ended()
    rmSync(root, { recursive: true, force: true })
  })

  it('runs a program of the PATH in the folder, with the session’s variables and the command’s own', async () => {
    mkdirSync(join(root, 'web'))
    const job = await jobs.start(node('console.log(process.cwd(), process.env.SITE, process.env.MORE); console.error("bad"); process.exit(3)', { env: { MORE: 'yes' }, cwd: 'web' }), 'allowed')
    expect(await job.done).toEqual({ code: 3 })
    expect(output()).toBe(`${join(root, 'web')} https://staging.test yes\nbad\n`)
  })

  it('has every line of a program that prints in bursts and exits at once', async () => {
    const burst = 'const line = "x".repeat(99) + "\\n"; let n = 0; const go = () => { process.stdout.write(line.repeat(5000)); if (++n < 5) setTimeout(go, 20); else process.exit(0) }; go()'
    const job = await jobs.start(node(burst), 'allowed')
    await job.done
    expect(output()).toHaveLength(100 * 5000 * 5)
  })

  it('refuses a second job with the key of one that runs, until it ended', async () => {
    const first = await jobs.start(node(IDLE, { key: 'tests' }), 'allowed')
    await expect(jobs.start(node('', { key: 'tests' }), 'allowed')).rejects.toThrow('“tests” is already running in this session. Stop it first.')
    const other = await jobs.start(node('', { key: 'lint' }), 'allowed')
    await other.done
    first.stop()
    expect(await first.done).toMatchObject({ stopped: true })
    await (await jobs.start(node('', { key: 'tests' }), 'allowed')).done
  })

  it('starts one of two asked for at the same moment with one key', async () => {
    const both = await Promise.allSettled([jobs.start(node(IDLE, { key: 'tests' }), 'allowed'), jobs.start(node(IDLE, { key: 'tests' }), 'allowed')])
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
  })

  it('says which program was not found, or could not start, and keeps no key', async () => {
    const start = (command: string) => jobs.start({ command, key: 'tests' }, 'allowed')
    await expect(start('renshi-no-such-program')).rejects.toThrow('renshi-no-such-program was not found on your PATH. Install it, or check its name.')
    await expect(start('./missing.sh')).rejects.toThrow('./missing.sh was not found, or is not a program.')
    writeFileSync(join(root, 'broken.sh'), '#!/no/such/shell\n', { mode: 0o755 })
    if (!isWindows) await expect(start('./broken.sh')).rejects.toThrow('./broken.sh could not start:')
    await (await jobs.start(node('', { key: 'tests' }), 'allowed')).done
  })

  it('refuses a folder outside the session’s, a link out of it included', async () => {
    await expect(jobs.start(node('', { cwd: '..' }), 'allowed')).rejects.toThrow('.. is outside the session’s folder.')
    await expect(jobs.start(node('', { cwd: 'nowhere' }), 'allowed')).rejects.toThrow('does not exist')
    if (isWindows) return
    symlinkSync(tmpdir(), join(root, 'out'))
    await expect(jobs.start(node('', { cwd: 'out' }), 'allowed')).rejects.toThrow('out is outside the session’s folder.')
  })

  it.skipIf(isWindows)('stops as Ctrl-C would: the program can say its last words', async () => {
    const job = await jobs.start(node(`process.on("SIGINT", () => { console.log("bye"); process.exit(130) }); console.log("ready"); ${IDLE}`), 'allowed')
    await vi.waitFor(() => expect(output()).toContain('ready'))
    job.stop()
    expect(await job.done).toEqual({ code: 130, stopped: true })
    expect(output()).toBe('ready\nbye\n')
  })

  it.skipIf(isWindows)('ends for good, 5 s later, a program that ignores the stop and what it started', { timeout: 15_000 }, async () => {
    // The leader goes at once; its child ignores the signal.
    const child = 'process.on("SIGINT", () => {}); console.log(process.pid); setInterval(() => {}, 1000)'
    const job = await jobs.start(node(`require("child_process").spawn(process.execPath, ["-e", ${JSON.stringify(child)}], { stdio: "inherit" }); ${IDLE}`, { key: 'tests' }), 'allowed')
    await vi.waitFor(() => expect(output()).toMatch(/\d+\n/), { timeout: 5000 })
    const pid = Number(output())
    const from = Date.now()
    job.stop()
    expect(await job.done).toMatchObject({ stopped: true })
    expect(Date.now() - from).toBeGreaterThan(4500)
    // Killed: the system may take a moment to reap an orphan on a busy machine.
    await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 2000 })
  })

  it('stops its jobs with the session, and starts none after', async () => {
    const job = await jobs.start(node(IDLE), 'allowed')
    jobs.dispose()
    await jobs.ended()
    expect(await job.done).toMatchObject({ stopped: true })
    await expect(jobs.start(node(''), 'allowed')).rejects.toThrow('The session is closed.')
  })

  it('leaves a detached one to the user when the session goes', async () => {
    const job = await jobs.start(node(IDLE, { detached: true }), 'allowed')
    const ended = vi.fn()
    void job.done.then(ended)
    jobs.dispose()
    await jobs.ended()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(ended).not.toHaveBeenCalled()
    job.stop()
    expect(await job.done).toMatchObject({ stopped: true })
  })

  it.skipIf(isWindows)('a job that ignores the stop does not outlive a quit', { timeout: 30_000 }, async () => {
    // A process of its own, as the app: it starts the job, stops its sessions and is gone at once.
    const app = join(root, 'app.mjs')
    const module = fileURLToPath(new URL('./session-jobs.ts', import.meta.url))
    const job = node(`process.on("SIGINT", () => {}); console.log(process.pid); ${IDLE}`)
    writeFileSync(
      app,
      `import { runnerImport } from ${JSON.stringify(import.meta.resolve('vite'))}
       import { readFileSync } from 'node:fs'
       const { module } = await runnerImport(${JSON.stringify(module)}, { configFile: false, logLevel: 'error' })
       const jobs = new module.SessionJobs({ cwd: () => ${JSON.stringify(root)}, environment: () => undefined, environmentName: () => undefined, env: () => process.env, variables: () => [] })
       await jobs.start(${JSON.stringify(job)}, 'allowed')
       while (!readFileSync(${JSON.stringify(log())}, 'utf8').includes('\\n')) await new Promise((r) => setTimeout(r, 50))
       jobs.dispose()
       process.exit(0)`
    )
    const quitting = spawn(process.execPath, [app], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, SHELL: '/usr/bin/false' } })
    expect((await once(quitting, 'exit'))[0]).toBe(0)
    const pid = Number(output())
    expect(alive(pid)).toBe(true)
    await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 10_000, interval: 200 })
  })

  describe('asked for by an agent', () => {
    it('asks with the command’s title, and nothing starts without a yes', async () => {
      const ask = vi.fn(async (_ask: JobAsk) => false)
      const command = node(`require("fs").writeFileSync("ran", "")`, { title: 'Run 3 tests', key: 'tests' })
      await expect(jobs.start(command, ask)).rejects.toThrow(JobDenied)
      expect(ask).toHaveBeenCalledExactlyOnceWith({ title: 'Run 3 tests' })
      // Nobody to ask, whatever the types say.
      await expect(jobs.start(command, undefined as never)).rejects.toThrow(JobDenied)
      await expect(jobs.start(command, async () => Promise.reject(new Error('gone')))).rejects.toThrow('gone')
      expect(existsSync(log())).toBe(false)
      expect(existsSync(join(root, 'ran'))).toBe(false)

      ask.mockResolvedValue(true)
      await (await jobs.start(command, ask)).done
      expect(existsSync(join(root, 'ran'))).toBe(true)
    })

    it('shows the command itself without a title', async () => {
      const ask = vi.fn(async (_ask: JobAsk) => false)
      await expect(jobs.start({ command: 'node', args: ['build.js', '--all'] }, ask)).rejects.toThrow('The user declined: node build.js --all.')
    })

    it('names another environment, and runs on the one that was asked about', async () => {
      const ask = vi.fn(async (_ask: JobAsk) => {
        own = 'production'
        return true
      })
      const print = (environment?: string) => node('console.log(process.env.SITE)', { title: 'Run 3 tests', environment })
      await (await jobs.start(print('production'), ask)).done
      expect(ask).toHaveBeenLastCalledWith({ title: 'Run 3 tests', environment: { id: 'production', name: 'Production' } })
      expect(output()).toBe('https://production.test\n')
      // The session's own, named or not, is no other one; the user changes it while the card is there.
      for (const environment of ['staging', undefined]) {
        own = 'staging'
        await (await jobs.start(print(environment), ask)).done
        expect(ask).toHaveBeenLastCalledWith({ title: 'Run 3 tests' })
        expect(output()).toBe('https://staging.test\n')
      }
      await expect(jobs.start(print('gone'), ask)).rejects.toThrow('That environment no longer exists.')
    })

    it('starts nothing when the session was deleted while the card was there', async () => {
      const job = jobs.start(node(''), async () => {
        jobs.dispose()
        return true
      })
      await expect(job).rejects.toThrow('The session is closed.')
    })
  })

  it('tells which variables an environment has, never their values', () => {
    expect(jobs.variables()).toEqual([{ name: 'SITE', set: true }, { name: 'TOKEN', set: false }])
    expect(jobs.variables('production')).toEqual([{ name: 'SITE', set: true }, { name: 'TOKEN', set: true }])
    expect(() => jobs.variables('gone')).toThrow('That environment no longer exists.')
  })
})
