import { describe, expect, it } from 'vitest'
import type { TestBatch, TestBatchStatus, TestCase, TestRun, TestRunResult, TestRunStatus } from '../shared'
import {
  batchDuration,
  batchHeadline,
  batchSummary,
  batchVariant,
  caseHistory,
  countTestFilters,
  displayTitle,
  EMPTY_TEST_FILTERS,
  errorSummary,
  failedRuns,
  filterTests,
  finishedRuns,
  formatTestDuration,
  hasTestFilters,
  inFolder,
  isImage,
  isTrace,
  isVideo,
  lastResultOf,
  latestResults,
  matchesTest,
  projectLabel,
  runCounts,
  runCrumbs,
  runDuration,
  testFilterOptions,
  testFilterSummary,
  testFolderTree,
  testsByFile,
  testsByFolder,
  testSnippet,
  testTags,
  testTitlePath,
  type TestFolderNode
} from './lib'

const batch = (status: TestBatchStatus, runs: TestRunStatus[]): TestBatch => ({
  kind: 'test-batch',
  id: 'b1',
  dir: '/b1',
  createdAt: 0,
  number: 1,
  status,
  config: 'playwright.config.ts',
  command: 'npx playwright test',
  selected: false,
  log: 'output.log',
  runs: runs.map((s, i) => ({ caseId: `${i}`, title: `${i}`, describes: [], file: 'a.spec.ts', line: i, status: s, results: [] }))
})

const test = (file: string, title = file, more: Partial<TestCase> = {}): TestCase => ({ id: `${file}#${title}`, title, describes: [], file, line: 1, column: 1, tags: [], projects: [], ...more })

const result = (more: Partial<TestRunResult> = {}): TestRunResult => ({ project: '', status: 'passed', outcome: 'expected', retry: 0, durationMs: 100, errors: [], attachments: [], ...more })

describe('batchHeadline', () => {
  it.each<[TestBatchStatus, TestRunStatus[], string]>([
    ['running', [], 'Starting…'],
    ['passed', ['passed'], 'All 1 test passed'],
    ['passed', ['passed', 'flaky'], 'All 2 tests passed'],
    ['passed', ['passed', 'skipped', 'skipped'], '1 test passed, 2 skipped'],
    ['passed', ['skipped', 'skipped'], '2 tests skipped'],
    ['passed', [], 'No tests ran'],
    ['failed', ['failed', 'passed', 'passed'], '1 of 3 tests failed'],
    ['errored', [], 'The tests did not run'],
    ['errored', ['did-not-run'], '1 test did not complete'],
    // A failure says more than the error that came with it.
    ['errored', ['failed', 'did-not-run'], '1 of 2 tests failed']
  ])('%s with %j: %s', (status, runs, headline) => {
    expect(batchHeadline(batch(status, runs))).toBe(headline)
  })

  it('counts only the tests that finished in a stopped batch', () => {
    expect(batchHeadline(batch('stopped', ['passed', 'failed', 'did-not-run', 'did-not-run']))).toBe('Stopped after 2 of 4 tests')
  })

  it('counts those with a verdict, skipped ones too, while a batch runs', () => {
    const running = batch('running', ['passed', 'skipped', 'running', 'pending'])
    expect(finishedRuns(running)).toBe(2)
    expect(batchHeadline(running)).toBe('Running 4 tests… 2 done')
  })
})

describe('a batch in a few words', () => {
  it('sums up its runs, the most telling first', () => {
    const b = batch('failed', ['passed', 'pending', 'failed', 'passed', 'flaky', 'did-not-run', 'skipped', 'running'])
    expect(batchSummary(b)).toBe('1 failed · 1 flaky · 1 did not run · 2 passed · 1 skipped · 1 running · 1 queued')
    expect(batchSummary(batch('errored', []))).toBe('No tests')
    expect(runCounts(b)).toEqual({ pending: 1, running: 1, passed: 2, failed: 1, flaky: 1, skipped: 1, 'did-not-run': 1 })
    expect(failedRuns(b).map((r) => r.caseId)).toEqual(['2'])
  })

  it('colours its badge', () => {
    expect((['passed', 'failed', 'errored', 'stopped', 'running'] as const).map(batchVariant)).toEqual(['success', 'destructive', 'warning', 'secondary', 'secondary'])
  })

  it('times it, up to now while it runs, never below zero', () => {
    const b = { ...batch('running', []), createdAt: 1000 }
    expect(batchDuration(b, 4000)).toBe(3000)
    expect(batchDuration(b, 500)).toBe(0)
    expect(batchDuration({ ...b, finishedAt: 2500 }, 9000)).toBe(1500)
  })

  it.each([
    [0, '0 ms'],
    [850.4, '850 ms'],
    [12_400, '12.4 s'],
    [185_000, '3 min 05 s'],
    [60_000, '1 min 00 s']
  ])('%d ms reads %s', (ms, text) => expect(formatTestDuration(ms)).toBe(text))
})

describe('a run', () => {
  const run = (more: Partial<TestRun>): TestRun => ({ caseId: 'a', title: 'a', describes: [], file: 'a.spec.ts', line: 1, status: 'failed', results: [], ...more })

  it('adds up its projects’ times', () => {
    expect(runDuration(run({ results: [result({ durationMs: 200 }), result({ durationMs: 50 })] }))).toBe(250)
    expect(runDuration(run({}))).toBe(0)
  })

  it('gives the first line of the error that failed it, before one that was expected', () => {
    const results = [
      result({ outcome: 'flaky', errors: [{ message: 'first try' }] }),
      result({ outcome: 'unexpected', errors: [{ message: '\n  Expected: 2  \nReceived: 3' }, { message: 'another' }] })
    ]
    expect(errorSummary(run({ results }))).toBe('Expected: 2')
    expect(errorSummary(run({ results: results.slice(0, 1) }))).toBe('first try')
    expect(errorSummary(run({ results: [result()] }))).toBe('')
  })

  it('is shown without its tags, nor a describe that only repeats it', () => {
    expect(displayTitle({ title: 'pays @smoke by card  @slow' })).toBe('pays by card')
    expect(displayTitle({ title: '@smoke' })).toBe('@smoke')
    expect(displayTitle({ title: 'mails me@shop.test' })).toBe('mails me@shop.test')
    expect(testTitlePath({ describes: ['Checkout', 'Card'], title: 'pays' })).toBe('Checkout › Card › pays')
    expect(runCrumbs({ describes: ['Checkout', 'pays @smoke'], title: 'pays' })).toEqual(['Checkout'])
  })

  it('names the browsers the way people do, other projects as written', () => {
    expect(['chromium', 'Mobile Safari', 'msedge', 'Logged in'].map(projectLabel)).toEqual(['Chromium', 'Mobile Safari', 'Edge', 'Logged in'])
  })

  it('knows its pictures, videos and traces', () => {
    expect(['image/png', 'image/jpeg', 'image/svg+xml', 'video/webm'].map(isImage)).toEqual([true, true, false, false])
    expect(['video/webm', 'video/mp4', 'image/png'].map(isVideo)).toEqual([true, true, false])
    expect([{ name: 'trace', path: 'x.zip' }, { name: 'mine', path: 'a/trace.zip' }, { name: 'data', path: 'data.zip' }].map(isTrace)).toEqual([true, true, false])
  })
})

describe('results over the session’s batches', () => {
  // Case ids are "0", "1", "2"…
  const first = batch('failed', ['failed', 'passed', 'passed', 'did-not-run'])
  const second = { ...batch('stopped', ['passed', 'did-not-run', 'pending', 'pending']), id: 'b2', number: 2 }
  const third = { ...batch('running', ['running']), id: 'b3', number: 3 }

  it('keeps each case’s latest verdict: a batch it never ran in says nothing', () => {
    const latest = latestResults([first, third, second])
    expect([...latest].map(([id, r]) => [id, r.status, r.batch.number])).toEqual([['0', 'running', 3], ['1', 'passed', 1], ['2', 'passed', 1]])
  })

  it('gives a case’s history, newest first', () => {
    expect(caseHistory([first, second], '0').map((h) => [h.batch.number, h.run.status])).toEqual([[2, 'passed'], [1, 'failed']])
    expect(caseHistory([first, second], '1').map((h) => h.batch.number)).toEqual([1])
    expect(caseHistory([first, second], 'gone')).toEqual([])
  })

  it('a case that never ran is skipped when the code says so', () => {
    const latest = latestResults([first])
    expect(lastResultOf(test('a', 'a', { id: '0' }), latest)).toBe('failed')
    expect(lastResultOf(test('a', 'a', { id: '0', skipped: true }), latest)).toBe('failed')
    expect(lastResultOf(test('a', 'a', { id: '3' }), latest)).toBe('not-run')
    expect(lastResultOf(test('a', 'a', { id: '3', skipped: true }), latest)).toBe('skipped')
  })
})

describe('the list of test cases', () => {
  const tests = [
    test('e2e/web/cart/add.spec.ts', 'adds', { tags: ['smoke', 'cart'] }),
    test('e2e/web/cart/add.spec.ts', 'removes', { tags: ['cart'], describes: ['Cart'] }),
    test('e2e/web/login.spec.ts', 'signs in', { tags: ['smoke'] }),
    test('root.spec.ts', 'opens')
  ]
  const none = latestResults([])

  it('groups by file and by folder', () => {
    expect(testsByFile(tests).map((g) => [g.file, g.tests.length])).toEqual([['e2e/web/cart/add.spec.ts', 2], ['e2e/web/login.spec.ts', 1], ['root.spec.ts', 1]])
    expect(testsByFolder(tests).map((g) => [g.folder, g.tests.length])).toEqual([['', 1], ['e2e/web', 1], ['e2e/web/cart', 2]])
  })

  it('makes a tree where folders holding only a folder are one', () => {
    const shape = (n: TestFolderNode): unknown => [n.name, n.path, n.tests.length, n.all.length, n.folders.map(shape)]
    expect(shape(testFolderTree(tests))).toEqual(['', '', 1, 4, [['e2e / web', 'e2e/web', 1, 3, [['cart', 'e2e/web/cart', 2, 2, []]]]]])
    expect(shape(testFolderTree([]))).toEqual(['', '', 0, 0, []])
  })

  it('offers what can narrow it, with how many tests each keeps', () => {
    const options = testFilterOptions(tests, none)
    expect(options.folders.map((o) => [o.value, o.label, o.count, o.depth])).toEqual([['', 'Top level', 1, 0], ['e2e/web', 'e2e / web', 3, 0], ['e2e/web/cart', 'cart', 2, 1]])
    expect(options.tags.map((o) => [o.value, o.count])).toEqual([['cart', 2], ['smoke', 2]])
    expect(options.results.map((o) => [o.label, o.count])).toEqual([['Failed', 0], ['Flaky', 0], ['Passed', 0], ['Skipped', 0], ['Not run yet', 4]])
    // All at the top level: no folder to pick.
    expect(testFilterOptions([tests[3]], none).folders).toEqual([])
    expect(testTags(tests)).toEqual(['cart', 'smoke'])
  })

  it('says what a filter is set to', () => {
    expect(testFilterSummary('tags', [])).toBe('Any')
    expect(testFilterSummary('tags', ['smoke'])).toBe('smoke')
    expect(testFilterSummary('tags', ['smoke', 'cart'])).toBe('2 selected')
    expect(testFilterSummary('folders', [''])).toBe('Top level')
    expect(testFilterSummary('results', ['not-run'])).toBe('Not run yet')
    expect(hasTestFilters({ ...EMPTY_TEST_FILTERS, query: 'x' })).toBe(false)
    expect(hasTestFilters({ ...EMPTY_TEST_FILTERS, folders: [''] })).toBe(true)
    expect(countTestFilters({ query: 'x', folders: ['a', 'b'], tags: ['c'], results: ['failed'] })).toBe(4)
  })

  it('filters by words, folders with what is below them, tags and results together', () => {
    const titles = (f: Partial<typeof EMPTY_TEST_FILTERS>) => filterTests(tests, { ...EMPTY_TEST_FILTERS, ...f }, none).map((t) => t.title)
    expect(titles({})).toHaveLength(4)
    expect(titles({ folders: ['e2e/web'] })).toEqual(['adds', 'removes', 'signs in'])
    expect(titles({ folders: ['', 'e2e/web/cart'] })).toEqual(['adds', 'removes', 'opens'])
    expect(titles({ folders: ['e2e/web'], tags: ['smoke'], query: 'SIGNS' })).toEqual(['signs in'])
    expect(titles({ results: ['failed'] })).toEqual([])
    expect(titles({ results: ['failed', 'not-run'] })).toHaveLength(4)
    // A folder whose name only starts the same is another one.
    expect(inFolder('e2e/website/a.spec.ts', 'e2e/web')).toBe(false)
  })

  it('finds every word in the title path, the file or the tags', () => {
    expect(matchesTest(tests[1], 'cart › REMOVES')).toBe(true)
    expect(matchesTest(tests[0], '@smoke add.spec')).toBe(true)
    expect(matchesTest(tests[1], '@smoke')).toBe(false)
    expect(matchesTest(tests[1], '  ')).toBe(true)
  })
})

describe('testSnippet', () => {
  const file = ["import { test } from './t'", '', "test.describe('Cart', () => {", "  test('adds', async ({ page }) => {", '    await page.goto(', "      '/'", '    )', '', '  })', '', "  test('wrapped', async ({", '    page', '  }) => {', '    go()', '  })', '})'].join('\n')

  it('takes a test up to the bracket that closes it', () => {
    const { start, lines } = testSnippet(file, 4)
    expect(start).toBe(4)
    expect([lines.length, lines.at(-1)]).toEqual([6, '  })'])
  })

  it('goes on past a signature on several lines', () => {
    expect(testSnippet(file, 11).lines).toEqual(["  test('wrapped', async ({", '    page', '  }) => {', '    go()', '  })'])
  })

  it('stays inside the file, and stops at the next statement or 200 lines', () => {
    expect(testSnippet('one', 9)).toEqual({ start: 1, lines: ['one'] })
    expect(testSnippet("test('a', run)\ntest('b', run)", 1).lines).toEqual(["test('a', run)"])
    expect(testSnippet(`test('long', () => {\n${'  x()\n'.repeat(500)}})`, 1).lines).toHaveLength(200)
  })
})
