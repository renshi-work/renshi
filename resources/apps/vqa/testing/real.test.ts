import { existsSync, readdirSync, readFileSync, symlinkSync } from 'node:fs'
import { createServer as createHttp } from 'node:http'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeHost, fakeSession, type FakeSession } from './fixtures/session'
import { shop } from './fixtures/shop'
import { said } from './fixtures/tools'
import { createTesting } from './testing'
import { toolsOf } from './tools'
import { batchSummary } from './words'

vi.mock('@renshi/server', () => ({ tool: <Def>(def: Def) => def }))

/**
 * Testing with the real Playwright and a real browser. Not part of `pnpm test`, as Playwright is no dependency of Renshi:
 *
 *   RENSHI_PLAYWRIGHT=/a/folder/node_modules pnpm vitest run resources/apps/vqa/testing/real.test.ts
 *
 * with @playwright/test installed there, its browser too (or RENSHI_PLAYWRIGHT_BROWSER=/path/of/chromium).
 */
const modules = process.env.RENSHI_PLAYWRIGHT

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer().listen(0, () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })

describe.skipIf(!modules)('with the real Playwright', () => {
  const sessions: FakeSession[] = []
  afterEach(async () => void (await Promise.all(sessions.splice(0).map((s) => s.dispose()))))

  async function project(files: Record<string, string> = {}) {
    const session = fakeSession({ ...shop, ...files })
    sessions.push(session)
    symlinkSync(modules!, join(session.folder, 'node_modules'))
    const port = await freePort()
    const browser = process.env.RENSHI_PLAYWRIGHT_BROWSER ?? ''
    session.environments = [
      { id: 'local', name: 'Local', session: true },
      { id: 'staging', name: 'Staging' }
    ]
    session.values = { local: { SHOP_PASSWORD: 'hunter2-secret', BASE_URL: `http://localhost:${port}`, BROWSER_PATH: browser }, staging: { SHOP_PASSWORD: '', BASE_URL: 'http://shop.invalid', BROWSER_PATH: browser } }
    return { session, ...createTesting(fakeHost(session)) }
  }
  const ids = (catalog: { tests: { id: string; title: string }[] }, ...titles: string[]) => catalog.tests.filter((t) => titles.includes(t.title)).map((t) => t.id)

  it('lists, runs, and says what failed', async () => {
    const { session, lists, runs, reads } = await project()
    expect((await reads.cases(session)).state).toBe('unlisted')
    const catalog = await lists.list(session, 'local')
    expect(catalog.tests.map((t) => `${t.file}:${t.line} ${t.describes.join('/')} ${t.title}`)).toMatchInlineSnapshot(`
      [
        "tests/checkout/basket.spec.ts:5 In the basket Applies a discount code",
        "tests/checkout/basket.spec.ts:20 In the basket Shows the total",
        "tests/checkout/basket.spec.ts:26  Picks a collection point @later",
        "tests/login.spec.ts:4  Keeps the discount after signing in",
        "tests/login.spec.ts:11  Passes the second time",
        "tests/slow.spec.ts:3  Waits 1",
        "tests/slow.spec.ts:3  Waits 2",
        "tests/slow.spec.ts:3  Waits 3",
        "tests/slow.spec.ts:3  Waits 4",
      ]
    `)
    expect(catalog).toMatchObject({ servers: true, testDirs: ['tests'], broken: [] })

    const batch = await runs.start(session, { tests: ids(catalog, 'Applies a discount code', 'Shows the total', 'Picks a collection point @later', 'Keeps the discount after signing in', 'Passes the second time') }, 'person')
    await runs.wait(session.id, batch.number, 60_000)
    const view = await reads.batch(session, 1)
    expect(view).toMatchObject({ status: 'failed', counts: { total: 5, passed: 1, failed: 2, flaky: 1, skipped: 1, notRun: 0 } })
    expect(view.results.map((r) => [r.title, r.verdict, r.headline])).toMatchInlineSnapshot(`
      [
        [
          "Applies a discount code",
          "failed",
          "The order total is €50.00, expected €45.00",
        ],
        [
          "Shows the total",
          "passed",
          undefined,
        ],
        [
          "Picks a collection point @later",
          "skipped",
          undefined,
        ],
        [
          "Keeps the discount after signing in",
          "failed",
          "The order total is €50.00, expected €45.00",
        ],
        [
          "Passes the second time",
          "flaky",
          "The heading “Thank you” never appeared",
        ],
      ]
    `)

    const { id } = view.results[0]
    const before = await reads.result(session, 1, id)
    expect(before).toMatchObject({ headline: 'The order total is €50.00, expected €45.00', same: 1, change: undefined })
    const [first] = before.projects[0].tries
    expect(first.steps.map((s) => [s.title, !!s.failed])).toEqual([
      ['Open the basket', false],
      ['Apply the code SPRING10', false],
      ['Check the total', true]
    ])
    expect(first.steps.flatMap((s) => s.steps!.map((c) => c.title))).toEqual(['Go to /basket', 'Fill “Discount code”', 'Click “Apply”', 'Wait', 'Check the order total'])
    expect(first).toMatchObject({ verdict: 'failed', failedStep: 2, printed: 'using SPRING10\n' })
    expect(first.failures[0]).toMatchObject({ expected: '€45.00', found: '€50.00', element: "getByTestId('order-total')", waitedMs: 700, file: 'tests/checkout/basket.spec.ts', line: 16 })
    expect(first.code[0]).toMatchObject({ from: 5, failing: 16 })
    expect(first.server).toMatch(/GET \/api\/discounts\/SPRING10/)
    expect([first.pictures.length, !!first.trace]).toEqual([1, true])
    // An old Playwright on a newer browser films nothing.
    if (first.videos.length) expect(first.steps.every((s, i) => s.videoAt! > (first.steps[i - 1]?.videoAt ?? -1))).toBe(true)

    await reads.readTrace(session, 1, id)
    const after = (await reads.result(session, 1, id)).projects[0].tries[0]
    if (before.traceToRead) {
      expect(after.browser).toMatchObject({ console: expect.arrayContaining([expect.objectContaining({ text: 'Discount code not found' })]), requests: [{ method: 'GET', path: '/api/discounts/SPRING10', status: 404 }] })
      expect(after.steps.every((s) => existsSync(s.picture!))).toBe(true)
    }
    expect((await reads.result(session, 1, id)).traceToRead).toBeUndefined()

    // A test that passed shows the page at each step too: Testing runs with `--trace=on`.
    const passed = view.results.find((r) => r.verdict === 'passed')!.id
    const unread = await reads.result(session, 1, passed)
    expect(!!unread.projects[0].tries[0].trace).toBe(true)
    if (unread.traceToRead) {
      await reads.readTrace(session, 1, passed)
      const shown = (await reads.result(session, 1, passed)).projects[0].tries[0]
      expect(shown.steps.length).toBeGreaterThan(0)
      expect(shown.steps.every((s) => s.picture && existsSync(s.picture))).toBe(true)
    }

    // What is typed in a field, and the address of the site, are in nothing Testing wrote.
    const { dir } = runs.find(session.id, 1)!
    for (const name of readdirSync(join(dir, 'results')).filter((n) => n.endsWith('.json'))) expect(readFileSync(join(dir, 'results', name), 'utf8')).not.toContain('hunter2')
    expect(readFileSync(join(dir, 'events.ndjson'), 'utf8')).not.toContain('localhost')
    expect(existsSync(join(session.folder, '.playwright-cli'))).toBe(false)

    // The agent reads the same, the two equal failures in one block, with one picture of them.
    const testing = { lists, runs, reads, forget: () => undefined }
    const tools = toolsOf(() => testing)
    const answer = await said(tools.read_test_batch, await tools.read_test_batch.run({ batch: 1 }, { session, caller: { kind: 'agent', chat: 'c' }, signal: new AbortController().signal }))
    expect(answer.text).toContain('## 2 tests: The order total is €50.00, expected €45.00')
    expect(answer.text).toMatch(/At the step “Check the total” \(tests\/checkout\/basket\.spec\.ts:\d+\)/)
    expect(answer.images).toHaveLength(1)
    expect(answer.images!.every((path) => existsSync(path))).toBe(true)
    expect(answer.text).not.toMatch(/hunter2|localhost/)
  }, 90_000)

  it('takes turns when the config starts a server, and not without one', async () => {
    const { session, lists, runs, reads } = await project()
    const catalog = await lists.list(session, 'local')
    const [one] = ids(catalog, 'Waits 1')
    await runs.start(session, { tests: ids(catalog, 'Waits 1', 'Waits 2') }, 'person')
    await runs.start(session, { tests: [one] }, 'person')
    await runs.start(session, { tests: [one], environment: 'staging' }, 'person')
    await expect.poll(async () => (await reads.list(session)).map((b) => b.status), { timeout: 20_000 }).toEqual(['failed', 'waiting', 'running'])
    expect((await reads.list(session))[1].waitsFor).toBe(1)
    await runs.stop(session, 1)
    await runs.wait(session.id, 2, 30_000)
    const ended = await reads.list(session)
    expect(ended.map((b) => [b.number, b.environment?.name, b.status, batchSummary(b)])).toEqual([
      [3, 'Staging', 'failed', 'Failed'],
      [2, 'Local', 'passed', 'Passed'],
      [1, 'Local', 'stopped', 'Stopped after 1 of 2']
    ])
    expect((await reads.batch(session, 3)).results[0].headline).toBe('/basket did not open: the site was not found')
  }, 90_000)

  it('says why nothing ran', async () => {
    const { session, lists, runs, reads } = await project()
    const started = async (request = {}) => {
      const { number } = await runs.start(session, request, 'person')
      await runs.wait(session.id, number, 60_000)
      return (await reads.batch(session, number)).problem
    }
    await lists.list(session, 'local')

    const { port } = new URL(session.values.local.BASE_URL)
    const other = createHttp((_, res) => res.end()).listen(Number(port))
    expect(await started()).toMatchObject({ kind: 'port', headline: `Port ${port} is already in use` })
    await new Promise((done) => other.close(done))

    const values = session.values.local
    session.values.local = { ...values, BROWSER_PATH: '', PLAYWRIGHT_BROWSERS_PATH: join(session.filesDir, 'no-browsers') }
    expect(await started({ tests: ids(await lists.current(session, 'local'), 'Shows the total') })).toMatchObject({ kind: 'browsers', command: expect.stringContaining('playwright install') })
    expect((await reads.list(session))[0]).toMatchObject({ status: 'not-started', counts: { failed: 0, notRun: 1 } })
    session.values.local = values

    session.write({ 'server.cjs': 'process.exit(3)' })
    expect(await started()).toMatchObject({ kind: 'server', headline: 'The app could not start' })

    // One file that cannot be read does not keep the others from running.
    session.write({ 'server.cjs': shop['server.cjs'], 'tests/login.spec.ts': 'const broken = (' })
    expect((await reads.cases(session)).stale).toBe(true)
    const catalog = await lists.list(session, 'local')
    expect([catalog.broken.map((b) => [b.file, b.line]), catalog.tests.length]).toEqual([[['tests/login.spec.ts', 1]], 7])
    const { number } = await runs.start(session, { tests: ids(catalog, 'Shows the total', 'Picks a collection point @later') }, 'person')
    await runs.wait(session.id, number, 60_000)
    expect(await reads.batch(session, number)).toMatchObject({ status: 'passed', counts: { passed: 1, skipped: 1 } })

    session.write({ 'playwright.config.ts': 'export default {\n  testDir: ,\n}' })
    await expect(lists.list(session, 'local')).rejects.toThrow('playwright.config.ts has an error on line 2')
    expect(await reads.cases(session)).toMatchObject({ state: 'failed', tests: { length: 7 }, problem: { kind: 'config', at: 2 } })

    session.write({ 'playwright.config.ts': shop['playwright.config.ts'] })
    session.values.local.BASE_URL = ''
    await expect(lists.list(session, 'local')).rejects.toThrow('playwright.config.ts stopped on line 4: BASE_URL has no value')
    expect(await reads.missingVariables(session)).toEqual({ names: ['BASE_URL', ...(process.env.RENSHI_PLAYWRIGHT_BROWSER ? [] : ['BROWSER_PATH'])], environment: 'Local', environmentId: 'local' })
  }, 120_000)
})
