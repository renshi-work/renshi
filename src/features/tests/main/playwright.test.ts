import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionJobs } from '../../../main/jobs/session-jobs'
import { isWindows } from '../../../main/platform'
import { nodePlaywright, type PlaywrightRunner } from './playwright'

/** The project's Playwright is a small script here: `pnpm check:playwright` runs the real one. */
describe.skipIf(isWindows)('nodePlaywright', () => {
  let root: string
  let jobs: SessionJobs
  let runner: PlaywrightRunner
  const CONFIG = 'web/playwright.config.ts'
  /** Installs `code` as the project's `playwright`. */
  const install = (code: string) => {
    const bin = join(root, 'node_modules', '.bin', 'playwright')
    mkdirSync(join(bin, '..'), { recursive: true })
    writeFileSync(bin, `#!/usr/bin/env node\nconst env = process.env, args = process.argv.slice(2), fs = require('fs')\n${code}\n`)
    chmodSync(bin, 0o755)
  }
  const listings = () => readdirSync(tmpdir()).filter((name) => name.startsWith('renshi-list-'))

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-playwright-')))
    jobs = new SessionJobs({
      cwd: () => root,
      environment: () => undefined,
      environmentName: () => undefined,
      env: () => ({ PATH: process.env.PATH ?? '', SITE: 'https://staging.test', CI: 'no' }),
      variables: () => []
    })
    runner = nodePlaywright(jobs)
  })
  afterEach(async () => {
    jobs.dispose()
    await jobs.ended()
    rmSync(root, { recursive: true, force: true })
  })

  it('says how to install Playwright when the folder has none', async () => {
    await expect(runner.list(root, CONFIG)).rejects.toThrow('Playwright is not installed in this folder.')
    await expect(runner.start(root, CONFIG, ['test'], { env: {}, log: join(root, 'log') })).rejects.toThrow('Playwright is not installed in this folder.')
  })

  it('lists from the file, whatever the suite prints, with the session’s variables', async () => {
    const before = listings()
    install(`console.log('{"noise": true}')
      fs.writeFileSync(env.PLAYWRIGHT_JSON_OUTPUT_FILE, JSON.stringify({ config: { rootDir: process.cwd(), projects: [] }, errors: [], suites: [
        { title: 'a.spec.ts', file: 'a.spec.ts', specs: [{ title: [env.SITE, env.CI, ...args].join(' '), file: 'a.spec.ts', line: 3, column: 1, tags: [], tests: [] }] }
      ] }))`)
    const catalog = await runner.list(root, CONFIG)
    expect(catalog.tests.map((t) => t.title)).toEqual([`https://staging.test 1 test --list --config=${CONFIG} --reporter=json`])
    expect(listings()).toEqual(before)
  })

  it('fails with the last lines Playwright printed when it wrote no list', async () => {
    install(`for (let i = 0; i < 100; i++) console.error('\\u001b[31mline ' + i + '\\u001b[0m'); process.exit(1)`)
    const error = await runner.list(root, CONFIG).catch((err: Error) => err.message)
    expect(error).toMatch(/^Playwright could not list the tests \(exit code 1\)\.\n\nline 70\n/)
    expect(error).toMatch(/line 99$/)
  })

  it('a listing the session’s end cut off is no listing', async () => {
    install(`fs.writeFileSync('started', ''); setInterval(() => {}, 1000)`)
    const list = runner.list(root, CONFIG)
    const failed = expect(list).rejects.toThrow('it was stopped, or took too long')
    await vi.waitFor(() => expect(existsSync(join(root, 'started'))).toBe(true), { timeout: 5000 })
    jobs.dispose()
    await failed
  })

  it('starts a batch with its output in the log, and stops it as Ctrl-C would', async () => {
    install(`process.on('SIGINT', () => { console.error('interrupted'); process.exit(130) }); console.log(env.EVENTS, env.SITE, env.CI, ...args); setInterval(() => {}, 1000)`)
    const log = join(root, 'output.log')
    const batch = await runner.start(root, CONFIG, ['test', '^a b$:3'], { env: { EVENTS: 'here' }, log })
    await vi.waitFor(() => expect(readFileSync(log, 'utf8')).toBe('here https://staging.test 1 test ^a b$:3\n'), { timeout: 5000 })
    batch.stop()
    expect(await batch.done).toEqual({ code: 130, stopped: true })
    expect(readFileSync(log, 'utf8')).toMatch(/interrupted\n$/)
  })

  it('leaves a trace viewer open when the session goes', async () => {
    install(`fs.writeFileSync('viewer', args.join(' ')); setTimeout(() => fs.writeFileSync('closed', ''), 600)`)
    await runner.showTrace(root, CONFIG, '/b/trace.zip')
    jobs.dispose()
    await vi.waitFor(() => expect(existsSync(join(root, 'closed'))).toBe(true), { timeout: 5000 })
    expect(readFileSync(join(root, 'viewer'), 'utf8')).toBe('show-trace /b/trace.zip')
  })
})
