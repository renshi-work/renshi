import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SessionJobs } from '../../../../main/jobs/session-jobs'
import { groupSpawn, isWindows, programSpawn, findOnPath } from '../../../../main/platform'
import type { TestAttachment, TestBatch, TestCaseSelection, TestRun } from '../../shared'
import { nodePlaywright } from '../playwright'
import { SessionTests } from '../session-tests'

/**
 * `pnpm check:playwright` (scripts/check-playwright.mjs): the real Playwright on a tiny project, through the feature's own
 * code (`SessionTests`, `nodePlaywright`, `SessionJobs`, our reporter), and what the batches then hold.
 */

const CONFIG = `const { defineConfig, devices } = require('@playwright/test')
module.exports = defineConfig({
  testDir: 'e2e',
  workers: 1,
  use: { screenshot: 'only-on-failure', video: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
})
`

const SPECS: Record<string, string> = {
  'e2e/shop.spec.js': `const { test, expect } = require('@playwright/test')
test.describe('Shop', () => {
  test('opens', { tag: '@smoke' }, async ({ page }) => {
    console.log('site: ' + process.env.SITE)
    await page.setContent('<h1>' + process.env.SITE + '</h1>')
    await expect(page.locator('h1')).toHaveText('https://staging.shop.test')
  })
  test('adds to the cart', async ({ page }) => {
    await page.setContent('<button>Buy</button>')
    await expect(page.locator('button')).toHaveText('Added', { timeout: 500 })
  })
})
`,
  'e2e/slow.spec.js': `const { test } = require('@playwright/test')
test('waits', async ({ page }) => {
  await page.setContent('<p>waiting</p>')
  console.log('waiting in ' + process.pid)
  await page.waitForTimeout(60_000)
})
test('comes after', async () => {})
`
}

function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(what)
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function until(what: string, done: () => boolean | Promise<boolean>, ms = 60_000) {
  for (const end = Date.now() + ms; !(await done()); await new Promise((next) => setTimeout(next, 100))) check(Date.now() < end, `Waited ${ms / 1000} s: ${what}`)
}

/** Installs `packages` with npm in `dir`, then Playwright's Chromium unless PLAYWRIGHT_BROWSERS_PATH gives one. */
async function install(dir: string, version: string) {
  const run = async (command: string, args: string[]) => {
    const path = /[\\/]/.test(command) ? command : await findOnPath(command)
    check(path, `${command} was not found.`)
    const s = await programSpawn(path, args)
    const child = groupSpawn(s.command, s.args, { cwd: dir, stdio: 'inherit', windowsVerbatimArguments: s.windowsVerbatimArguments })
    const code = await new Promise((done) => child.once('close', done).once('error', done))
    check(code === 0, `${command} ${args.join(' ')} failed (${String(code)}).`)
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), '{ "private": true }')
  await run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--no-save', `@playwright/test@${version}`])
  await run(join(dir, 'node_modules', '.bin', isWindows ? 'playwright.cmd' : 'playwright'), ['install', '--only-shell', 'chromium'])
}

/** Runs every step, or throws at the first that fails. `dir`: where Playwright is kept from one run to the next. */
export async function checkPlaywright(dir: string, version: string, log: (line: string) => void): Promise<void> {
  await install(dir, version)
  // Inside it, so that its node_modules is found.
  const root = realpathSync(mkdtempSync(join(dir, 'project-')))
  const attachables: Array<TestBatch | TestCaseSelection> = []
  const jobs = new SessionJobs({
    cwd: () => root,
    environment: () => undefined,
    environmentName: () => undefined,
    env: () => ({ ...(process.env as Record<string, string>), SITE: 'https://staging.shop.test' }),
    variables: () => [{ name: 'SITE', set: true }]
  })
  const reporterDir = mkdtempSync(join(tmpdir(), 'renshi-reporter-'))
  const tests = new SessionTests({
    attachables: {
      list: () => attachables,
      add: (a) => void attachables.push(a),
      changed: () => {},
      folder: (_kind, id) => {
        const folder = join(root, '.renshi', id)
        mkdirSync(folder, { recursive: true })
        return folder
      }
    },
    cwd: () => root,
    config: () => 'playwright.config.js',
    environment: () => undefined,
    reporterDir,
    runner: nodePlaywright(jobs)
  })
  const ended = async (batch: TestBatch) => {
    await tests.waitForBatch(batch.number, 120_000, new AbortController().signal)
    check(batch.status !== 'running', `Batch #${batch.number} did not end.`)
  }
  const run = (batch: TestBatch, title: string): TestRun => {
    const found = batch.runs.find((r) => r.title === title)
    check(found, `“${title}” is missing from batch #${batch.number}.`)
    return found
  }
  try {
    writeFileSync(join(root, 'playwright.config.js'), CONFIG)
    mkdirSync(join(root, 'e2e'))
    for (const [file, text] of Object.entries(SPECS)) writeFileSync(join(root, file), text)

    const catalog = await tests.list()
    const titles = catalog.tests.map((t) => `${t.file}:${t.line} ${[...t.describes, t.title].join(' › ')} ${t.tags.join()}`.trim())
    const expected = ['e2e/shop.spec.js:3 Shop › opens smoke', 'e2e/shop.spec.js:8 Shop › adds to the cart', 'e2e/slow.spec.js:2 waits', 'e2e/slow.spec.js:7 comes after']
    check(JSON.stringify(titles) === JSON.stringify(expected), `The list differs:\n${titles.join('\n')}\n${catalog.errors.join('\n')}`)
    log('lists the tests')

    const id = (title: string) => catalog.tests.find((t) => t.title === title)!.id
    const shop = await tests.run([id('opens'), id('adds to the cart')])
    await ended(shop)
    const output = await tests.log(shop.id)
    check(shop.status === 'failed' && shop.runs.length === 2, `The batch is ${shop.status} with ${shop.runs.length} tests: ${shop.error ?? ''}\n${output}`)
    check(run(shop, 'opens').status === 'passed', `“opens” is ${run(shop, 'opens').status}.\n${output}`)
    check(output.includes('site: https://staging.shop.test'), `The session’s variable did not reach the test:\n${output}`)
    log('a pass, with the session’s variables')

    const failed = run(shop, 'adds to the cart')
    const [result] = failed.results
    check(failed.status === 'failed' && result.project === 'chromium' && result.status === 'failed', `“adds to the cart” is ${JSON.stringify(failed)}`)
    check(/Added/.test(result.errors[0]?.message) && result.errors[0].location?.file === join('e2e', 'shop.spec.js'), `Its error is ${JSON.stringify(result.errors)}`)
    const has = (what: string, is: (a: TestAttachment) => boolean) => {
      const file = result.attachments.find(is)
      check(file && statSync(tests.file(shop.id, file.path)).size > 0, `No ${what} in ${JSON.stringify(result.attachments)}`)
    }
    has('screenshot', (a) => a.contentType === 'image/png')
    has('video', (a) => a.contentType === 'video/webm')
    has('trace', (a) => a.name === 'trace')
    check((JSON.parse(readFileSync(join(shop.dir, 'batch.json'), 'utf8')) as TestBatch).status === 'failed', 'batch.json differs.')
    log('a failure, with its screenshot, video and trace')

    const slow = await tests.run([id('waits'), id('comes after')])
    let worker = 0
    await until('the slow test starts', async () => (worker = Number(/waiting in (\d+)/.exec(await tests.log(slow.id))?.[1] ?? 0)) > 0 || slow.status !== 'running')
    check(worker, `The slow batch ended early: ${await tests.log(slow.id)}`)
    tests.stop()
    await ended(slow)
    check(slow.status === 'stopped', `The stopped batch is ${slow.status}.`)
    const statuses = slow.runs.map((r) => r.status).join()
    check(statuses === 'did-not-run,did-not-run', `The stopped batch’s tests are ${statuses}.`)
    // Windows ends the tree at once: no last words.
    check(isWindows || run(slow, 'waits').results[0]?.status === 'interrupted', `Playwright did not report the test it cut off: ${JSON.stringify(slow.runs)}`)
    check(!alive(worker), 'A worker of the stopped batch still runs.')
    log('a stopped batch, with nothing left running')
  } finally {
    jobs.dispose()
    await jobs.ended()
    for (const folder of [root, reporterDir]) rmSync(folder, { recursive: true, force: true })
  }
}
