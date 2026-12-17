import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JobEnd } from '@renshi/app-sdk/server'
import type { ChatId } from '../../../shared/core/ids'
import type { TestBatch, TestCase, TestCaseSelection, TestCatalog } from '../shared'
import { testCaseId } from './catalog'
import type { PlaywrightRunner, TestProcess } from './playwright'
import type { ReporterEvent } from './reporter'
import { SessionTests, type TestsHost } from './session-tests'

const CHAT = 'chat-1' as ChatId

const testCase = (file: string, line: number, title: string, describes: string[] = []): TestCase => ({
  id: testCaseId(file, describes, title),
  title,
  describes,
  file,
  line,
  column: 1,
  tags: [],
  projects: []
})

const LOGIN = testCase('e2e/login.spec.ts', 4, 'signs in', ['Login'])
const CART = testCase('e2e/cart.spec.ts', 9, 'adds an item')
const LATER = testCase('e2e/cart.spec.ts', 20, 'removes an item')

/** A `playwright test` that does nothing until the test says: its reporter's events, then its end. */
class FakeProcess implements TestProcess {
  stopped = 0
  exited = false
  private end!: (end: JobEnd) => void
  readonly done = new Promise<JobEnd>((end) => (this.end = end))
  constructor(readonly args: string[], readonly env: Record<string, string>, readonly log: string) {}
  stop() {
    this.stopped++
  }
  /** What our reporter would append to $RENSHI_TEST_EVENTS. */
  report(...events: ReporterEvent[]) {
    for (const e of events) appendFileSync(this.env.RENSHI_TEST_EVENTS, `${JSON.stringify(e)}\n`)
  }
  exit(code: number | null) {
    this.exited = true
    this.end({ code, ...(this.stopped && { stopped: true }) })
  }
}

/** What a test left running: ended before its folder goes. */
const cleanups: Array<() => Promise<void>> = []

/** A session in a temporary folder whose Playwright lists `tests` and runs fake processes. */
function fakeSession(root: string, opts: { batches?: TestBatch[]; tests?: TestCase[]; config?: string } = {}) {
  const attachables: Array<TestBatch | TestCaseSelection> = [...(opts.batches ?? [])]
  const drafts: Record<string, string[]> = { [CHAT]: [] }
  const processes: FakeProcess[] = []
  let changes = 0
  const catalog = (): TestCatalog => ({ config: 'playwright.config.ts', tests: opts.tests ?? [LOGIN, CART], projects: [], listedAt: 0, errors: [] })
  const runner: PlaywrightRunner = {
    list: vi.fn(async () => catalog()),
    start: vi.fn(async (_cwd: string, _config: string, args: string[], { env, log }: { env: Record<string, string>; log: string }) => {
      const process = new FakeProcess(args, env, log)
      processes.push(process)
      return process
    }),
    showTrace: vi.fn(async () => {})
  }
  const host: TestsHost = {
    attachables: {
      list: () => attachables,
      add: (a, chatId) => {
        attachables.push(a)
        if (chatId) drafts[chatId].push(a.id)
      },
      changed: () => void changes++,
      folder: (kind, id) => {
        const dir = join(root, '.renshi', 'sessions', 's1', kind === 'test-batch' ? 'test-batches' : 'test-cases', id)
        mkdirSync(dir, { recursive: true })
        return dir
      }
    },
    cwd: () => root,
    config: () => ('config' in opts ? opts.config : 'playwright.config.ts'),
    environment: () => 'Staging',
    reporterDir: join(root, 'reporter'),
    runner
  }
  const tests = new SessionTests(host)
  cleanups.push(async () => {
    for (const p of processes) if (!p.exited) p.exit(null)
    await vi.waitFor(() => expect(attachables.filter((a) => a.kind === 'test-batch' && a.status === 'running')).toEqual([]))
  })
  /** The process of the batch just started, once Playwright was found. */
  const started = async () => {
    await vi.waitFor(() => expect(processes.length).toBeGreaterThan(0))
    return processes.at(-1)!
  }
  return { tests, attachables, drafts, processes, runner, started, changes: () => changes }
}

describe('SessionTests', () => {
  let root: string
  beforeEach(() => (root = mkdtempSync(join(tmpdir(), 'renshi-tests-'))))
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup()
    rmSync(root, { recursive: true, force: true })
  })

  it('lists the cases once per config, again on refresh', async () => {
    const { tests, runner } = fakeSession(root)
    expect(tests.listed()).toBeNull()
    await tests.list()
    expect(tests.listed()).toMatchObject({ config: 'playwright.config.ts' })
    await tests.list()
    expect(runner.list).toHaveBeenCalledTimes(1)
    expect(runner.list).toHaveBeenCalledWith(root, 'playwright.config.ts')
    await tests.list(true)
    expect(runner.list).toHaveBeenCalledTimes(2)
  })

  it('refuses to list or run without a Playwright config', async () => {
    const { tests } = fakeSession(root, { config: undefined })
    expect(tests.listed()).toBeNull()
    await expect(tests.list()).rejects.toThrow('No Playwright config was found in this project.')
    await expect(tests.run([])).rejects.toThrow('No Playwright config was found in this project.')
  })

  it('runs a selection as exactly its files and lines, with our reporter', async () => {
    const { tests, started, attachables } = fakeSession(root)
    const batch = await tests.run([CART.id])
    const process = await started()
    const file = join(root, 'e2e', 'cart.spec.ts').replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
    expect(process.args).toEqual([
      'test',
      '--config=playwright.config.ts',
      `--reporter=list,${join(root, 'reporter', 'renshi-reporter.cjs')}`,
      `--output=${join(batch.dir, 'output')}`,
      '--trace=retain-on-failure',
      `^${file}$:9`
    ])
    expect(process.env).toEqual({ RENSHI_TEST_EVENTS: join(batch.dir, 'events.ndjson') })
    expect(process.log).toBe(join(batch.dir, 'output.log'))
    expect(existsSync(join(root, 'reporter', 'renshi-reporter.cjs'))).toBe(true)
    expect(batch).toMatchObject({
      kind: 'test-batch',
      number: 1,
      status: 'running',
      selected: true,
      environment: 'Staging',
      command: 'npx playwright test --config=playwright.config.ts e2e/cart.spec.ts:9'
    })
    expect(batch.runs.map((r) => [r.caseId, r.status])).toEqual([[CART.id, 'pending']])
    expect(attachables).toContain(batch)
  })

  it('runs the whole suite without filters, and takes the cases Playwright finds', async () => {
    const { tests, started } = fakeSession(root, { tests: [CART] })
    const batch = await tests.run([], CHAT)
    const process = await started()
    expect(process.args.some((a) => a.startsWith('^'))).toBe(false)
    expect(batch).toMatchObject({ selected: false, startedBy: CHAT, byAgent: true })
    // The suite has a test written since the listing (LOGIN): it joins the batch.
    const ref = (t: TestCase) => ({ file: join(root, t.file), line: t.line, describes: t.describes, title: t.title, project: 'chromium' })
    const passed = (t: TestCase): ReporterEvent => ({ type: 'test-end', ...ref(t), retry: 0, status: 'passed', outcome: 'expected', duration: 812.4, errors: [], attachments: [] })
    process.report(
      { type: 'begin', tests: [ref(CART), ref(LOGIN)] },
      { type: 'test-begin', ...ref(LOGIN), retry: 0 },
      passed(LOGIN),
      passed(CART),
      { type: 'end', status: 'passed' }
    )
    process.exit(0)
    await tests.waitForBatch(1, 5000, new AbortController().signal)
    expect(batch.status).toBe('passed')
    const login = batch.runs.find((r) => r.caseId === LOGIN.id)!
    expect(login).toMatchObject({ status: 'passed', results: [{ project: 'chromium', durationMs: 812, outcome: 'expected' }] })
    expect(batch.runs.map((r) => r.caseId)).toEqual([CART.id, LOGIN.id])
    expect(JSON.parse(readFileSync(join(batch.dir, 'batch.json'), 'utf8'))).toMatchObject({ id: batch.id, status: 'passed' })
  })

  it('reads the events as they come, a line or a character split between two writes included', async () => {
    const PAY = testCase('e2e/pay.spec.ts', 3, 'paie en é')
    const { tests, started } = fakeSession(root, { tests: [PAY] })
    const batch = await tests.run([PAY.id])
    const process = await started()
    const ref = { file: join(root, PAY.file), line: PAY.line, describes: PAY.describes, title: PAY.title, project: 'chromium' }
    const lines = [
      { type: 'test-begin', ...ref, retry: 0 },
      { type: 'test-end', ...ref, retry: 0, status: 'passed', outcome: 'expected', duration: 5, errors: [], attachments: [] }
    ].map((e) => `${JSON.stringify(e)}\n`)
    const bytes = Buffer.from(lines.join(''))
    const accent = bytes.indexOf(Buffer.from('é'), Buffer.byteLength(lines[0]))
    // Three writes: the first line and half the second, then up to the middle of its "é", then the rest.
    const cuts = [Buffer.byteLength(lines[0]) + 10, accent + 1]
    const pieces = [bytes.subarray(0, cuts[0]), bytes.subarray(cuts[0], cuts[1]), bytes.subarray(cuts[1])]
    for (const piece of pieces) {
      appendFileSync(process.env.RENSHI_TEST_EVENTS, piece)
      // The poller (every 400 ms) reads each piece on its own.
      await new Promise((resolve) => setTimeout(resolve, 450))
    }
    await vi.waitFor(() => expect(batch.runs[0].status).toBe('passed'))
    expect(batch.runs).toEqual([expect.objectContaining({ caseId: PAY.id, title: 'paie en é', status: 'passed' })])
    process.exit(0)
  })

  it('gives the last 512 KB of a long log from a line start, never a broken character', async () => {
    const { tests, started } = fakeSession(root)
    const batch = await tests.run([LOGIN.id])
    const process = await started()
    process.exit(0)
    await tests.waitForBatch(1, 5000, new AbortController().signal)
    // 1 MB of lines with two-byte characters: a cut by bytes falls inside one.
    const line = `${'é'.repeat(40)} ${'x'.repeat(19)}\n`
    writeFileSync(join(batch.dir, batch.log), line.repeat(Math.ceil((1024 * 1024) / Buffer.byteLength(line))))
    const log = await tests.log(batch.id)
    expect(Buffer.byteLength(log)).toBeLessThanOrEqual(512 * 1024)
    expect(Buffer.byteLength(log)).toBeGreaterThan(500 * 1024)
    expect(log.startsWith('é')).toBe(true)
    expect(log).not.toContain('�')
  })

  it('refuses a second batch while one runs', async () => {
    const { tests, started } = fakeSession(root)
    await tests.run([LOGIN.id])
    const process = await started()
    await expect(tests.run([CART.id])).rejects.toThrow('Test batch #1 is already running. Stop it first.')
    process.exit(0)
    await tests.waitForBatch(1, 5000, new AbortController().signal)
    const next = await tests.run([CART.id])
    expect(next.number).toBe(2)
  })

  it('refuses cases that are no longer listed', async () => {
    const { tests } = fakeSession(root)
    await expect(tests.run(['gone'])).rejects.toThrow('Those tests no longer exist. Refresh the list.')
  })

  it('returns a running batch with its progress when the wait ends first', async () => {
    const { tests, started } = fakeSession(root)
    await tests.run([LOGIN.id])
    await started()
    const batch = await tests.waitForBatch(1, 20, new AbortController().signal)
    expect(batch.status).toBe('running')
    await expect(tests.waitForBatch(7, 20, new AbortController().signal)).rejects.toThrow('There is no test batch #7 in this session.')
  })

  it('stops the run when its batch is deleted', async () => {
    const { tests, started } = fakeSession(root)
    const batch = await tests.run([LOGIN.id])
    const process = await started()
    tests.deleted({ kind: 'download', id: 'other' })
    expect(process.stopped).toBe(0)
    tests.deleted(batch)
    expect(process.stopped).toBe(1)
    process.exit(null)
    await tests.waitForBatch(1, 5000, new AbortController().signal)
    expect(batch.status).toBe('stopped')
  })

  it('does not make the folder of a batch deleted while it stopped again', async () => {
    const { tests, started } = fakeSession(root)
    const batch = await tests.run([LOGIN.id])
    const process = await started()
    tests.deleted(batch)
    rmSync(batch.dir, { recursive: true })
    process.exit(null)
    await tests.waitForBatch(1, 5000, new AbortController().signal)
    expect(existsSync(batch.dir)).toBe(false)
  })

  it('gives no verdict to the test a stop cut off, nor to those after it', async () => {
    const { tests, started } = fakeSession(root, { tests: [LOGIN, CART, LATER] })
    const batch = await tests.run([])
    const process = await started()
    const ref = (t: TestCase) => ({ file: join(root, t.file), line: t.line, describes: t.describes, title: t.title, project: '' })
    const end = { type: 'test-end' as const, retry: 0, duration: 5, errors: [], attachments: [] }
    process.report(
      { ...end, ...ref(LOGIN), status: 'passed', outcome: 'expected' },
      // As Playwright 1.66 reports it.
      { ...end, ...ref(CART), status: 'interrupted', outcome: 'skipped' }
    )
    tests.stop()
    process.exit(130)
    await tests.waitForBatch(1, 5000, new AbortController().signal)
    expect(batch.status).toBe('stopped')
    expect(batch.runs.map((r) => r.status)).toEqual(['passed', 'did-not-run', 'did-not-run'])
  })

  it('stops the run when the session goes', async () => {
    const { tests, started } = fakeSession(root)
    await tests.run([LOGIN.id])
    const process = await started()
    tests.dispose()
    expect(process.stopped).toBe(1)
  })

  it('marks a batch the app quit in the middle of as stopped when the session loads', () => {
    const running: TestBatch = {
      kind: 'test-batch',
      id: 'b1',
      dir: join(root, 'b1'),
      createdAt: 0,
      number: 1,
      status: 'running',
      config: 'playwright.config.ts',
      command: 'npx playwright test',
      selected: false,
      log: 'output.log',
      runs: [
        { caseId: 'a', title: 'a', describes: [], file: 'a.spec.ts', line: 1, status: 'passed', results: [] },
        { caseId: 'b', title: 'b', describes: [], file: 'a.spec.ts', line: 2, status: 'running', results: [] },
        { caseId: 'c', title: 'c', describes: [], file: 'a.spec.ts', line: 3, status: 'pending', results: [] }
      ]
    }
    const { attachables } = fakeSession(root, { batches: [running] })
    expect(attachables[0]).toBe(running)
    expect(running).toMatchObject({ status: 'stopped', error: 'The app quit while this batch was running.' })
    expect(running.runs.map((r) => r.status)).toEqual(['passed', 'did-not-run', 'did-not-run'])
  })

  it('hands its batches to the Testing app as they are: who started them, files by their full path, one output', async () => {
    const dir = join(root, '.renshi', 'sessions', 's1', 'test-batches', 'b1')
    mkdirSync(join(dir, 'output'), { recursive: true })
    writeFileSync(join(dir, 'output.log'), 'Running 1 test\n')
    writeFileSync(join(dir, 'output', 'shot.png'), '')
    const shot = { name: 'screenshot', contentType: 'image/png', path: 'output/shot.png' }
    const kept: TestBatch = {
      kind: 'test-batch',
      id: 'b1',
      dir,
      createdAt: 1,
      number: 4,
      startedBy: CHAT,
      byAgent: true,
      status: 'failed',
      config: 'playwright.config.ts',
      environment: 'Staging',
      command: 'npx playwright test',
      selected: true,
      log: 'output.log',
      runs: [
        {
          caseId: 'a',
          title: 'a',
          describes: [],
          file: 'a.spec.ts',
          line: 1,
          status: 'failed',
          results: [{ project: '', status: 'failed', outcome: 'unexpected', retry: 0, durationMs: 5, errors: [{ message: 'no' }], attachments: [shot, { ...shot, path: '../../secret.png' }] }]
        }
      ]
    }
    const { tests } = fakeSession(root, { batches: [kept] })
    const [plain] = await tests.kept()
    expect(plain).not.toHaveProperty('output')
    expect(plain).not.toHaveProperty('kind')
    expect(plain).toMatchObject({ id: 'b1', number: 4, startedBy: 'agent', status: 'failed', environment: 'Staging', dir })
    expect(plain.runs[0].results[0].attachments).toEqual([{ ...shot, path: join(dir, 'output', 'shot.png') }])
    expect((await tests.kept(4))[0].output).toBe('Running 1 test\n')
    // Nothing changed in what Renshi keeps.
    expect(kept.runs[0].results[0].attachments[0].path).toBe('output/shot.png')
  })

  it("attaches listed cases to the chat's next message, with cases.json in their folder", async () => {
    const { tests, attachables, drafts } = fakeSession(root)
    await tests.attach(CHAT, [LOGIN.id])
    const selection = attachables.at(-1) as TestCaseSelection
    expect(selection).toMatchObject({ kind: 'test-cases', capturedIn: CHAT, cases: [{ test: LOGIN }] })
    expect(drafts[CHAT]).toEqual([selection.id])
    expect(JSON.parse(readFileSync(join(selection.dir, 'cases.json'), 'utf8')).cases).toEqual([{ test: LOGIN }])
    await expect(tests.attach(CHAT, ['gone'])).rejects.toThrow('Those tests no longer exist. Refresh the list.')
  })

  it('attaches cases of a batch with their result there', async () => {
    const { tests, started, attachables } = fakeSession(root)
    const batch = await tests.run([LOGIN.id])
    ;(await started()).exit(1)
    await tests.waitForBatch(1, 5000, new AbortController().signal)
    await tests.attach(CHAT, [LOGIN.id], batch.id)
    const selection = attachables.at(-1) as TestCaseSelection
    expect(selection.cases).toEqual([{ test: LOGIN, run: batch.runs[0], batch: { id: batch.id, number: 1, dir: batch.dir } }])
  })

  it('keeps the files of a batch inside its folder', async () => {
    const { tests } = fakeSession(root)
    const batch = await tests.run([LOGIN.id])
    expect(tests.file(batch.id, 'output/trace.zip')).toBe(join(batch.dir, 'output', 'trace.zip'))
    expect(() => tests.file(batch.id, '../../secret')).toThrow('That file is not part of the batch.')
    expect(() => tests.file('gone', 'x')).toThrow('That test batch was deleted.')
  })
})
