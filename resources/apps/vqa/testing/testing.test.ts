import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { verdictOf } from './batches'
import { FAKE_PLAYWRIGHT, plan, type Plan } from './fixtures/playwright'
import { fakeHost, fakeSession, type FakeSession } from './fixtures/session'
import type { Host } from './host'
import { createTesting } from './testing'
import type { RunRequest } from './types'
import { batchSummary } from './words'
import { kept, NO_FILTERS, rowsOf, treeOf } from './pages/tree'

const sessions: FakeSession[] = []
afterEach(async () => void (await Promise.all(sessions.splice(0).map((s) => s.dispose()))))

const SPEC = "test('Pays', () => {\n  one()\n})\ntest('Refunds', () => {\n  two()\n})\n"
const pays = { file: 'tests/pay.spec.ts', line: 1, title: 'Pays' }
const refunds = { file: 'tests/pay.spec.ts', line: 4, title: 'Refunds' }
const finds = { file: 'tests/search/find.spec.ts', line: 1, title: 'Finds', describes: ['By name'], tags: ['@smoke'] }

async function project(what: Plan = { tests: [pays, refunds, finds] }, more: Partial<Host> = {}) {
  const session = fakeSession({ ...FAKE_PLAYWRIGHT, 'tests/pay.spec.ts': SPEC, 'tests/search/find.spec.ts': "test('Finds', () => {})\n", 'src/pay.ts': 'export {}\n' })
  sessions.push(session)
  plan(session, what)
  const host = fakeHost(session, more)
  const testing = createTesting(host)
  const { runs, reads } = testing
  /** Runs as the person does, to the end. */
  const run = async (request: RunRequest = {}) => {
    const { number } = await runs.start(session, request, 'person')
    await runs.wait(session.id, number, 20_000)
    return reads.batch(session, number)
  }
  const id = async (title: string) => (await reads.cases(session)).tests.find((t) => t.title === title)!.id
  return { session, host, ...testing, run, id }
}
const states = async ({ reads, session }: Awaited<ReturnType<typeof project>>) => (await reads.list(session)).map((b) => [b.number, b.name, batchSummary(b)])

describe('the list of tests', () => {
  it('is asked for once, kept, and said to be old when a test file changes', async () => {
    const { session, lists, reads } = await project()
    expect(await reads.cases(session)).toMatchObject({ state: 'unlisted', config: 'playwright.config.ts', tests: [] })
    await Promise.all([lists.list(session), lists.list(session)])
    expect(session.asked).toHaveLength(1)
    const cases = await reads.cases(session)
    expect(cases).toMatchObject({ state: 'listed', stale: false, notes: {} })
    expect(cases.tests.map((t) => [t.file, t.title, t.describes, t.tags])).toEqual([
      ['tests/pay.spec.ts', 'Pays', [], []],
      ['tests/pay.spec.ts', 'Refunds', [], []],
      ['tests/search/find.spec.ts', 'Finds', ['By name'], ['smoke']]
    ])
    session.write({ 'src/pay.ts': 'export const total = 1\n' })
    expect((await reads.cases(session)).stale).toBe(false)
    session.write({ 'tests/pay.spec.ts': `${SPEC}\n` })
    expect((await reads.cases(session)).stale).toBe(true)
  })

  it("runs with the config of the session's own folder, five folders down", async () => {
    const deep = 'envs/dev_aws/mygenie/tests/e2e'
    const { 'playwright.config.ts': config, ...rest } = FAKE_PLAYWRIGHT
    const session = fakeSession({ ...rest, [`${deep}/playwright.config.ts`]: config, [`${deep}/pay.spec.ts`]: SPEC })
    sessions.push(session)
    const { reads } = createTesting(fakeHost(session))
    expect(await reads.cases(session)).toMatchObject({ state: 'unlisted', config: `${deep}/playwright.config.ts` })
  })

  it('leaves out a file that cannot be read, and runs the others', async () => {
    const p = await project({ tests: [pays, refunds, finds].slice(0, 2), broken: ['tests/search/find.spec.ts'] })
    await p.lists.list(p.session)
    expect(await p.reads.cases(p.session)).toMatchObject({ state: 'listed', broken: [{ file: 'tests/search/find.spec.ts', line: 3, message: 'Unexpected token' }], tests: { length: 2 } })
    expect(await p.run()).toMatchObject({ status: 'passed', name: 'All tests', counts: { total: 2, passed: 2 } })
  })

  it('keeps the last tests under the reason when it cannot be made again', async () => {
    const { session, lists, reads } = await project()
    await lists.list(session)
    plan(session, { tests: [], stop: 'SyntaxError: /p/playwright.config.ts: Unexpected token (14:5)' })
    await expect(lists.list(session)).rejects.toThrow('playwright.config.ts has an error on line 14. Playwright cannot list the tests until it is fixed.')
    expect(await reads.cases(session)).toMatchObject({ state: 'failed', tests: { length: 3 }, problem: { kind: 'config', at: 14 } })
  })

  it('says when Playwright is not there, or no config is', async () => {
    const { session, lists, reads } = await project()
    session.write({ 'web/playwright.config.ts': '' })
    expect(lists.configOf(session)).toBe('playwright.config.ts')
    const other = createTesting(fakeHost(session, { chosenConfig: () => 'web/playwright.config.ts' }))
    expect(other.lists.configOf(session)).toBe('web/playwright.config.ts')
    const bare = fakeSession({ 'playwright.config.ts': '' })
    const none = fakeSession({})
    sessions.push(bare, none)
    await expect(lists.list(bare)).rejects.toThrow('Playwright is not installed in this folder')
    expect(await reads.cases(none)).toMatchObject({ state: 'none' })
  })

  it('tells the tests that are new, and those whose own code changed since they ran', async () => {
    const p = await project({ tests: [pays, refunds] })
    await p.lists.list(p.session)
    await p.run({ tests: [await p.id('Pays'), await p.id('Refunds')] })
    p.session.write({ 'tests/pay.spec.ts': `// moved\n${SPEC.replace('two()', 'three()')}` })
    plan(p.session, { tests: [{ ...pays, line: 2 }, { ...refunds, line: 5 }, finds] })
    await p.lists.list(p.session)
    expect((await p.reads.cases(p.session)).notes).toEqual({ [await p.id('Refunds')]: 'changed', [await p.id('Finds')]: 'new' })
  })
})

describe('a batch', () => {
  it('is there at once, fills as tests end, and is numbered after those of before', async () => {
    const p = await project({ tests: [pays, { ...refunds, ms: 1500 }, { ...finds, result: 'skipped' }] }, {
      oldBatches: async (_session, output) => [
        {
          ...(output === 7 && { output: 'Running 1 test' }),
          id: 'old',
          number: 7,
          startedBy: 'person',
          status: 'passed',
          createdAt: 1,
          config: 'playwright.config.ts',
          command: 'npx playwright test',
          selected: false,
          dir: '/kept/old',
          runs: [{ caseId: 'a', title: 'Pays', describes: [], file: 'tests/pay.spec.ts', line: 1, status: 'passed', results: [] }]
        }
      ]
    })
    await p.lists.list(p.session)
    const { number } = await p.runs.start(p.session, {}, 'person')
    expect(await states(p)).toEqual([
      [8, 'All tests', 'Starting…'],
      [7, 'All tests', 'Passed']
    ])
    await expect.poll(async () => (await states(p))[0][2], { timeout: 5000 }).toBe('1 of 3')
    const marks = await p.reads.marks(p.session)
    expect(marks.marks).toMatchObject({ [await p.id('Pays')]: { verdict: 'passed', batch: 8 }, [await p.id('Refunds')]: { verdict: 'running' }, [await p.id('Finds')]: { verdict: 'waiting' } })
    expect(marks.active.map((b) => b.number)).toEqual([8])
    expect((await p.reads.result(p.session, 8, await p.id('Refunds'))).projects[0].tries[0]).toMatchObject({ verdict: 'running' })
    await p.runs.wait(p.session.id, number, 20_000)
    expect((await states(p))[0][2]).toBe('2 passed, 1 skipped')
    // The one of before opens through the same reads, read only.
    expect(await p.reads.batch(p.session, 7)).toMatchObject({ number: 7, old: true, results: [{ title: 'Pays', verdict: 'passed' }] })
    expect(await p.reads.output(p.session, 7)).toBe('Running 1 test')
    expect((await p.reads.result(p.session, 7, 'a')).batch).toMatchObject({ number: 7, old: true })
    expect((await p.reads.marks(p.session)).active).toEqual([])
  })

  it('runs some, a whole file, what failed, and again', async () => {
    const p = await project({ tests: [{ ...pays, result: 'failed' }, refunds, finds] })
    await p.lists.list(p.session)
    const first = await p.run({ tests: [await p.id('Pays'), await p.id('Refunds')] })
    expect(first).toMatchObject({ name: 'pay.spec.ts', status: 'failed', command: 'npx playwright test tests/pay.spec.ts --config playwright.config.ts' })
    expect(first.results.map((r) => [r.title, r.headline])).toEqual([
      ['Pays', 'The heading “Thank you” never appeared'],
      ['Refunds', undefined]
    ])
    expect(p.session.asked.at(-1)).toMatchObject({ title: 'Run 2 tests', env: { CI: '1' } })
    plan(p.session, { tests: [pays, refunds, finds] })
    const second = await p.run({ again: 1, only: 'failed' })
    expect(second).toMatchObject({ name: '1 failed of batch 1', status: 'passed', command: 'npx playwright test tests/pay.spec.ts:1 --config playwright.config.ts' })
    expect((await p.run({ again: 1 })).results).toHaveLength(2)
    expect((await p.reads.history(p.session, await p.id('Pays'))).results.map((r) => [r.batch, r.verdict])).toEqual([
      [3, 'passed'],
      [2, 'passed'],
      [1, 'failed']
    ])
    await expect(p.runs.start(p.session, { tests: ['gone'] }, 'agent')).rejects.toThrow('This test is no longer in the code')
    expect(await p.reads.list(p.session)).toHaveLength(3)
  })

  it('tells what fails in one browser only, and what passed on a second try', async () => {
    const p = await project({ tests: [{ ...pays, projects: ['Chromium', 'WebKit'], result: 'failed', only: ['WebKit'] }, { ...refunds, result: 'flaky' }] })
    const batch = await p.run()
    expect(batch.counts).toMatchObject({ failed: 1, flaky: 1 })
    expect(batch.results[0].only).toEqual(['WebKit'])
    const result = await p.reads.result(p.session, 1, batch.results[0].id)
    expect(result.projects.map((r) => [r.name, r.verdict])).toEqual([
      ['WebKit', 'failed'],
      ['Chromium', 'passed']
    ])
    expect(result.projects[0].tries[0].code).toEqual([{ file: 'tests/pay.spec.ts', from: 1, lines: ["test('Pays', () => {", '  one()', '})'], failing: 1 }])
    expect((await p.reads.result(p.session, 1, batch.results[1].id)).projects[0].tries.map((t) => [t.retry, t.verdict])).toEqual([
      [0, 'failed'],
      [1, 'passed']
    ])
  })

  it('stops: what ended is kept, what was cut off did not run', async () => {
    const p = await project({ tests: [pays, { ...refunds, ms: 20_000 }, finds] })
    const { number } = await p.runs.start(p.session, {}, 'person')
    await expect.poll(async () => (await p.reads.batch(p.session, number)).counts.passed, { timeout: 8000 }).toBe(1)
    await p.runs.stop(p.session, number)
    const batch = await p.reads.batch(p.session, number)
    expect(batch).toMatchObject({ status: 'stopped', counts: { passed: 1, notRun: 2 } })
    expect(batchSummary(batch)).toBe('Stopped after 1 of 3')
    plan(p.session, { tests: [pays, refunds, finds] })
    expect(await p.run({ again: number, only: 'not-run' })).toMatchObject({ name: '2 others of batch 1', counts: { total: 2, passed: 2 } })
  })

  it('says why none of its tests ran', async () => {
    const p = await project()
    await p.lists.list(p.session)
    plan(p.session, { tests: [], stop: 'Error: http://localhost:3000 is already used, make sure that nothing is running on the port/url.' })
    expect(await p.run()).toMatchObject({ status: 'not-started', problem: { kind: 'port', headline: 'Port 3000 is already in use' }, counts: { total: 3, notRun: 3 } })
    const message = "Error: browserType.launch: Executable doesn't exist at /h/ms-playwright/webkit-2100/pw_run.sh\nnpx playwright install"
    plan(p.session, { tests: [pays, refunds].map((t) => ({ ...t, result: 'failed' as const, message })) })
    expect(await p.run({ tests: [await p.id('Pays'), await p.id('Refunds')] })).toMatchObject({ status: 'not-started', problem: { kind: 'browsers', command: 'npx playwright install webkit' }, counts: { failed: 0, notRun: 2 } })
  })

  it('shows the test the others need first when it is what failed', async () => {
    const signsIn = { file: 'tests/auth.setup.ts', line: 1, title: 'signs in', always: true, result: 'failed' as const, message: 'Error: wrong password' }
    const p = await project({ tests: [{ ...signsIn }, pays, refunds] })
    await p.lists.list(p.session)
    const batch = await p.run({ tests: [await p.id('Pays')] })
    expect(batch).toMatchObject({ status: 'failed', counts: { failed: 1, notRun: 1 } })
    expect(batch.results.map((r) => [r.title, r.verdict, r.headline])).toEqual([
      ['signs in', 'failed', 'wrong password'],
      ['Pays', 'not-run', undefined]
    ])
  })
})

describe('several batches', () => {
  it('run together', async () => {
    const p = await project({ tests: [{ ...pays, ms: 1500 }] })
    await p.lists.list(p.session)
    await p.runs.start(p.session, {}, 'person')
    await p.runs.start(p.session, {}, 'person')
    await expect.poll(async () => (await p.reads.list(p.session)).map((b) => b.status), { timeout: 5000 }).toEqual(['running', 'running'])
  })

  it('take turns when the tests start the app themselves; one that waits can be stopped', async () => {
    const p = await project({ tests: [{ ...pays, ms: 1200 }], servers: true })
    await p.lists.list(p.session)
    for (let i = 0; i < 4; i++) await p.runs.start(p.session, {}, 'person')
    const now = async () => (await states(p)).map((s) => s[2])
    await expect.poll(now, { timeout: 5000 }).toEqual(['Waiting for batch 3', 'Waiting for batch 2', 'Waiting for batch 1', '0 of 1'])
    await p.runs.stop(p.session, 3)
    expect((await now())[1]).toBe('Stopped')
    await p.runs.wait(p.session.id, 4, 20_000)
    expect(await now()).toEqual(['Passed', 'Stopped', 'Passed', 'Passed'])
    const times = (await p.reads.list(p.session)).filter((b) => b.status === 'passed')
    expect(times[0].finishedAt! - times[0].durationMs!).toBeGreaterThanOrEqual(times[1].finishedAt!)
  })
})

describe('environments', () => {
  const environments = [
    { id: 'local', name: 'Local', session: true },
    { id: 'staging', name: 'Staging' }
  ]
  const withTwo = async (what?: Plan) => {
    const p = await project(what)
    p.session.environments = environments
    p.session.values = { local: { BASE_URL: 'http://localhost:3000' }, staging: { BASE_URL: 'https://staging.shop.test', TOKEN: '' } }
    return p
  }

  it("a batch keeps its own: the marks and 'it passed' look at the one picked", async () => {
    const p = await withTwo()
    await p.run()
    const pay = await p.id('Pays')
    expect(p.session.asked.map((c) => c.environment)).toEqual([undefined, undefined])
    p.lists.pickEnvironment(p.session, 'staging')
    expect((await p.reads.marks(p.session)).marks).toEqual({})
    plan(p.session, { tests: [{ ...pays, result: 'failed' }, refunds, finds] })
    const batch = await p.run({ tests: undefined })
    expect(batch.environment).toEqual({ id: 'staging', name: 'Staging' })
    expect(p.session.asked.at(-1)!.environment).toBe('staging')
    expect((await p.reads.result(p.session, 2, pay)).change).toBeUndefined()
    // Again: on its own environment, whatever is picked.
    expect((await p.run({ again: 1 })).environment?.id).toBe('local')
    expect((await p.reads.result(p.session, 3, pay)).change).toMatchObject({ files: [] })
  })

  it('a change of the session does not make old what opened a site elsewhere, a change of a test does', async () => {
    const p = await withTwo()
    await p.run()
    await p.run({ environment: 'staging' })
    const before = async () => Object.values((await p.reads.marks(p.session)).marks).map((m) => !!m.before)
    const wait = () => new Promise((done) => setTimeout(done, 1100))
    expect(await before()).toEqual([false, false, false])
    p.session.write({ 'src/pay.ts': 'export const total = 45\nexport const tax = 1\n' })
    await wait()
    expect(await before()).toEqual([true, true, true])
    const change = (await p.reads.result(p.session, 1, await p.id('Pays'))).change!
    expect(change.files).toMatchObject([{ path: 'src/pay.ts', status: 'modified', added: 2, removed: 1, at: expect.any(Number) }])
    expect((await p.reads.batch(p.session, 1)).changedSince).toBe(1)
    p.lists.pickEnvironment(p.session, 'staging')
    expect(await before()).toEqual([false, false, false])
    expect((await p.reads.batch(p.session, 2)).changedSince).toBeUndefined()
    p.session.write({ 'tests/pay.spec.ts': `${SPEC}// more\n` })
    await wait()
    expect(await before()).toEqual([true, true, true])
  }, 20_000)

  it('names the variables the tests read that have no value, and no other', async () => {
    const p = await withTwo()
    p.session.values.staging.UNUSED = ''
    p.session.write({ 'tests/pages/basket.page.ts': 'const { TOKEN } = process.env\nprocess.env.BASE_URL\nprocess.env.UNDECLARED\n' })
    await p.lists.list(p.session, 'local')
    expect(await p.reads.missingVariables(p.session)).toBeUndefined()
    p.lists.pickEnvironment(p.session, 'staging')
    await p.lists.list(p.session, 'staging')
    expect(await p.reads.missingVariables(p.session)).toEqual({ names: ['TOKEN'], environment: 'Staging', environmentId: 'staging' })
  })

  it('an agent is asked once for another environment, and a refusal leaves no batch', async () => {
    const p = await withTwo()
    await p.lists.list(p.session, 'local')
    const { number } = await p.runs.start(p.session, { environment: 'staging' }, 'agent')
    expect(p.session.asked.filter((c) => c.environment === 'staging')).toHaveLength(1)
    await p.runs.wait(p.session.id, number, 20_000)
    p.lists.pickEnvironment(p.session, 'staging')
    const own = await p.runs.start(p.session, {}, 'agent')
    expect(own.environmentId).toBe('local')
    await p.runs.wait(p.session.id, own.number, 20_000)
    p.session.deny = true
    await expect(p.runs.start(p.session, { environment: 'staging' }, 'agent')).rejects.toThrow('You did not allow it')
    expect(await p.reads.list(p.session)).toHaveLength(2)
  })
})

describe('the past of a test', () => {
  it('is passing, failing, or flaky when the same code gave both', async () => {
    const p = await project()
    await p.run()
    const id = await p.id('Pays')
    const trend = async () => (await p.reads.history(p.session, id)).trend
    expect(await trend()).toBe('passing')
    p.session.write({ 'src/pay.ts': 'broken\n' })
    plan(p.session, { tests: [{ ...pays, result: 'failed' }, refunds, finds] })
    await p.run()
    expect(await trend()).toBe('failing')
    expect(await p.reads.result(p.session, 2, id)).toMatchObject({ headline: 'The heading “Thank you” never appeared', change: { files: [{ path: 'src/pay.ts' }] } })
    plan(p.session, { tests: [pays, refunds, finds] })
    await p.run()
    expect(await trend()).toBe('flaky')
  })
})

describe('a process that died', () => {
  it('leaves its batches stopped, with what their tests had written', async () => {
    const p = await project({ tests: [pays, { ...refunds, ms: 20_000 }], servers: true })
    await p.lists.list(p.session)
    await p.runs.start(p.session, {}, 'person')
    await p.runs.start(p.session, {}, 'person')
    await expect.poll(async () => (await p.reads.batch(p.session, 1)).counts.passed, { timeout: 8000 }).toBe(1)
    const next = createTesting(p.host)
    expect((await next.reads.list(p.session)).map((b) => [b.status, b.problem?.headline, b.counts.passed])).toEqual([
      ['stopped', 'Renshi closed while it ran', 0],
      ['stopped', 'Renshi closed while it ran', 1]
    ])
    next.runs.jobsLost(['job-2'])
    expect(await next.reads.list(p.session)).toHaveLength(2)
  })

  it('Renshi may lose the command alone', async () => {
    const p = await project({ tests: [{ ...pays, ms: 20_000 }] })
    const { number } = await p.runs.start(p.session, {}, 'person')
    await expect.poll(async () => (await p.reads.list(p.session))[0].status, { timeout: 8000 }).toBe('running')
    p.runs.jobsLost([p.runs.find(p.session.id, number)!.jobId!])
    expect((await p.reads.list(p.session))[0].status).toBe('stopped')
  })
})

it('forgets a session that was deleted', async () => {
  const p = await project()
  await p.run()
  p.forget(p.session.id)
  expect(await p.reads.list(p.session)).toEqual([])
  expect((await p.reads.cases(p.session)).state).toBe('unlisted')
})

it('a batch is deleted with its results; one that runs is not', async () => {
  const p = await project({ tests: [{ ...pays, ms: 600 }] })
  await p.lists.list(p.session)
  const { number } = await p.runs.start(p.session, {}, 'person')
  expect(() => p.runs.remove(p.session, number)).toThrow('Stop this batch')
  await p.runs.wait(p.session.id, number, 20_000)
  p.runs.remove(p.session, number)
  expect(await p.reads.list(p.session)).toEqual([])
  expect((await p.reads.marks(p.session)).marks).toEqual({})
})

it('holds 1,000 tests: what a page reads, filters and draws takes a frame or so', async () => {
  const tests = Array.from({ length: 1000 }, (_, i) => ({ file: `tests/${i % 40}.spec.ts`, line: i + 1, title: `Test ${i}`, result: i % 10 ? ('passed' as const) : ('failed' as const) }))
  const p = await project({ tests })
  const took: Record<string, number> = {}
  const time = async <T>(name: string, work: () => T | Promise<T>): Promise<T> => {
    const start = performance.now()
    const value = await work()
    took[name] = Math.round(performance.now() - start)
    return value
  }
  await p.lists.list(p.session)
  const cases = await time('cases', () => p.reads.cases(p.session))
  expect(cases.tests).toHaveLength(1000)
  // The list's tree, a search and a filter, as the Test cases side does at each key.
  const tree = await time('tree', () => rowsOf(treeOf(cases.tests), {}, () => false))
  expect(tree.length).toBeGreaterThan(1000)
  expect((await time('search', () => kept(cases.tests, 'test 99', NO_FILTERS, {}))).length).toBe(19)
  const batch = await time('run', () => p.run())
  expect(batch.counts).toMatchObject({ total: 1000, failed: 100, passed: 900 })
  const marks = await time('marks', () => p.reads.marks(p.session))
  expect((await time('filter', () => kept(cases.tests, '', { ...NO_FILTERS, result: ['failed'] }, marks.marks))).length).toBe(100)
  await time('batch', () => p.reads.batch(p.session, batch.number))
  await time('list', () => p.reads.list(p.session))
  await time('result', () => p.reads.result(p.session, batch.number, batch.results[0].id))
  if (process.env.RENSHI_MEASURE) console.log('1,000 tests, ms:', took)
  for (const name of ['cases', 'tree', 'search', 'marks', 'filter', 'batch', 'list', 'result']) expect(took[name], name).toBeLessThan(300)
  // Light rows: what a try left is read only when a result is opened.
  expect(JSON.stringify(batch).length / 1000).toBeLessThan(400)
}, 60_000)

it('a verdict is one failure among several browsers, and no verdict while one still runs', () => {
  const t = (project: string, verdict: 'passed' | 'failed' | 'running' | 'skipped' | 'not-run', again = false, n = 1) => ({ n, project, retry: 0, verdict, again })
  expect(verdictOf([], 2).verdict).toBe('waiting')
  expect(verdictOf([t('a', 'passed')], 2).verdict).toBe('running')
  expect(verdictOf([t('a', 'failed')], 2)).toMatchObject({ verdict: 'failed', only: null })
  expect(verdictOf([t('a', 'failed', true)], 1).verdict).toBe('running')
  expect(verdictOf([t('a', 'passed'), t('b', 'skipped')], 2).verdict).toBe('passed')
  expect(verdictOf([t('a', 'passed'), t('b', 'not-run')], 2).verdict).toBe('not-run')
})

it('puts everything of a batch in the session’s files', async () => {
  const p = await project()
  await p.run()
  expect(p.runs.find(p.session.id, 1)!.dir.startsWith(join(p.session.filesDir, 'batches'))).toBe(true)
})
