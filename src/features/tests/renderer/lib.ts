import type { TestAttemptStatus, TestBatch, TestBatchStatus, TestCase, TestRun, TestRunStatus } from '../shared'

/** The title without the "@tags" Playwright lets authors write inside it (they are in `tags` anyway). */
export function displayTitle(t: Pick<TestCase, 'title'>): string {
  return t.title.replace(/(^|\s)@\S+/g, '').replace(/\s{2,}/g, ' ').trim() || t.title
}

/** "Checkout › Pays with a card": the describes and the title. */
export function testTitlePath(t: Pick<TestCase, 'describes' | 'title'>): string {
  return [...t.describes, t.title].join(' › ')
}

export const RUN_STATUS_LABELS: Record<TestRunStatus, string> = {
  pending: 'Queued',
  running: 'Running',
  passed: 'Passed',
  failed: 'Failed',
  flaky: 'Flaky',
  skipped: 'Skipped',
  'did-not-run': 'Did not run'
}

export const BATCH_STATUS_LABELS: Record<TestBatchStatus, string> = {
  running: 'Running',
  passed: 'Passed',
  failed: 'Failed',
  errored: 'Errored',
  stopped: 'Stopped'
}

/** Badge variant of a batch status. */
export function batchVariant(status: TestBatchStatus): 'success' | 'destructive' | 'warning' | 'secondary' {
  if (status === 'passed') return 'success'
  if (status === 'failed') return 'destructive'
  if (status === 'errored') return 'warning'
  return 'secondary'
}

/** Most telling first. */
const SUMMARY_ORDER: TestRunStatus[] = ['failed', 'flaky', 'did-not-run', 'passed', 'skipped', 'running', 'pending']

/** "2 failed · 5 passed". */
export function batchSummary(batch: TestBatch): string {
  const counts = new Map<TestRunStatus, number>()
  for (const run of batch.runs) counts.set(run.status, (counts.get(run.status) ?? 0) + 1)
  const parts = SUMMARY_ORDER.filter((s) => counts.get(s)).map((s) => `${counts.get(s)} ${RUN_STATUS_LABELS[s].toLowerCase()}`)
  return parts.join(' · ') || 'No tests'
}

export function failedRuns(batch: TestBatch): TestRun[] {
  return batch.runs.filter((r) => r.status === 'failed')
}

/** Runs with a verdict, for how far a running batch is and a stopped one got. */
export function finishedRuns(batch: TestBatch): number {
  return batch.runs.filter((r) => r.status !== 'pending' && r.status !== 'running' && r.status !== 'did-not-run').length
}

export function runDuration(run: TestRun): number {
  return run.results.reduce((sum, r) => sum + r.durationMs, 0)
}

/** "850 ms", "12.4 s", "3 min 05 s". */
export function formatTestDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`
  const s = Math.round(ms / 1000)
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`
}

/** The latest result of each test case over the session's batches (newest batch first wins). */
export function latestResults(batches: TestBatch[]): Map<string, { status: TestRunStatus; batch: TestBatch }> {
  const latest = new Map<string, { status: TestRunStatus; batch: TestBatch }>()
  for (const batch of [...batches].sort((a, b) => b.number - a.number)) {
    for (const run of batch.runs) {
      if (latest.has(run.caseId) || run.status === 'pending' || run.status === 'did-not-run') continue
      latest.set(run.caseId, { status: run.status, batch })
    }
  }
  return latest
}

/** Every verdict of a test case over the session's batches, newest first (queued and never-started ones left out). */
export function caseHistory(batches: TestBatch[], caseId: string): { batch: TestBatch; run: TestRun }[] {
  const history: { batch: TestBatch; run: TestRun }[] = []
  for (const batch of [...batches].sort((a, b) => b.number - a.number)) {
    const run = batch.runs.find((r) => r.caseId === caseId)
    if (run && run.status !== 'pending' && run.status !== 'did-not-run') history.push({ batch, run })
  }
  return history
}

/** Test cases grouped by file, in listing order. */
export function testsByFile(tests: TestCase[]): { file: string; tests: TestCase[] }[] {
  const groups = new Map<string, TestCase[]>()
  for (const t of tests) groups.set(t.file, [...(groups.get(t.file) ?? []), t])
  return [...groups].map(([file, tests]) => ({ file, tests }))
}

/** The folder a test's file sits in, relative to the session's folder ('' at the top level). */
export function testFolder(file: string): string {
  const i = file.lastIndexOf('/')
  return i < 0 ? '' : file.slice(0, i)
}

/** What the list calls the top-level folder. */
export const ROOT_FOLDER_LABEL = 'Top level'

export function folderLabel(folder: string): string {
  return folder || ROOT_FOLDER_LABEL
}

/** Test cases grouped by folder (sorted by path), in listing order inside each. */
export function testsByFolder(tests: TestCase[]): { folder: string; tests: TestCase[] }[] {
  const groups = new Map<string, TestCase[]>()
  for (const t of tests) {
    const folder = testFolder(t.file)
    groups.set(folder, [...(groups.get(folder) ?? []), t])
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([folder, tests]) => ({ folder, tests }))
}


/** A folder of the test tree: its tests and subfolders. `path` is '' for the top level. */
export interface TestFolderNode {
  path: string
  /** Shown name; a chain of folders holding nothing but one subfolder is shown as one ("e2e / specs"). */
  name: string
  folders: TestFolderNode[]
  tests: TestCase[]
  /** Every test below it, subfolders included. */
  all: TestCase[]
}

/** The folder tree of the tests, sorted by name, tests in listing order. */
export function testFolderTree(tests: TestCase[]): TestFolderNode {
  const root: TestFolderNode = { path: '', name: '', folders: [], tests: [], all: [] }
  for (const t of tests) {
    let node = root
    node.all.push(t)
    const folder = testFolder(t.file)
    for (const part of folder ? folder.split('/') : []) {
      const path = node.path ? `${node.path}/${part}` : part
      let child = node.folders.find((f) => f.path === path)
      if (!child) {
        child = { path, name: part, folders: [], tests: [], all: [] }
        node.folders.push(child)
      }
      node = child
      node.all.push(t)
    }
    node.tests.push(t)
  }
  const compact = (node: TestFolderNode): TestFolderNode => {
    let current = node
    while (current.path && !current.tests.length && current.folders.length === 1) {
      const only = current.folders[0]
      current = { ...only, name: `${current.name} / ${only.name}` }
    }
    current.folders = current.folders.map(compact).sort((a, b) => a.name.localeCompare(b.name))
    return current
  }
  return compact(root)
}

/** The distinct tags of the tests, sorted. */
export function testTags(tests: TestCase[]): string[] {
  return [...new Set(tests.flatMap((t) => t.tags))].sort((a, b) => a.localeCompare(b))
}

/** What a test case last did in this session, in the words of the list and its filter. */
export type LastResult = 'passed' | 'failed' | 'flaky' | 'skipped' | 'running' | 'not-run'

export const LAST_RESULT_LABELS: Record<LastResult, string> = {
  passed: 'Passed',
  failed: 'Failed',
  flaky: 'Flaky',
  skipped: 'Skipped',
  running: 'Running',
  'not-run': 'Not run yet'
}

/** The options of the last-result filter, most telling first ("running" is transient and not one). */
export const LAST_RESULT_FILTERS: LastResult[] = ['failed', 'flaky', 'passed', 'skipped', 'not-run']

/** A test never run in this session counts as skipped when it is skipped in the code. */
export function lastResultOf(test: TestCase, latest: ReturnType<typeof latestResults>): LastResult {
  const last = latest.get(test.id)
  if (last) {
    const status = last.status
    if (status === 'passed' || status === 'failed' || status === 'flaky' || status === 'skipped' || status === 'running') return status
  }
  return test.skipped ? 'skipped' : 'not-run'
}

/** What narrows the list: words, folders (each with its subfolders), tags and last results. */
export interface TestFilters {
  query: string
  folders: string[]
  tags: string[]
  results: LastResult[]
}

export const EMPTY_TEST_FILTERS: TestFilters = { query: '', folders: [], tags: [], results: [] }

/** True when a filter other than the search words is set. */
export function hasTestFilters(f: TestFilters): boolean {
  return f.folders.length > 0 || f.tags.length > 0 || f.results.length > 0
}

export function countTestFilters(f: TestFilters): number {
  return f.folders.length + f.tags.length + f.results.length
}

/** The filter dimensions, in menu order. */
export type TestFilterKey = 'results' | 'folders' | 'tags'
export const TEST_FILTER_KEYS: TestFilterKey[] = ['results', 'folders', 'tags']
export const TEST_FILTER_LABELS: Record<TestFilterKey, string> = { results: 'Last result', folders: 'Folder', tags: 'Tag' }

/** One choice of a filter dimension, with how many tests it keeps. Folders also carry their depth in the tree and full path. */
export interface TestFilterOption {
  value: string
  label: string
  count: number
  depth: number
  path?: string
}

/** Every dimension's choices for these tests: results in menu order, folders as the list's tree, tags sorted. */
export function testFilterOptions(tests: TestCase[], latest: ReturnType<typeof latestResults>): Record<TestFilterKey, TestFilterOption[]> {
  const results = tests.map((t) => lastResultOf(t, latest))
  const tree = testFolderTree(tests)
  const folders: TestFilterOption[] = []
  if (tree.tests.length && tree.folders.length) {
    folders.push({ value: '', label: ROOT_FOLDER_LABEL, count: tree.tests.length, depth: 0, path: ROOT_FOLDER_LABEL })
  }
  const walk = (node: TestFolderNode, depth: number) => {
    for (const f of node.folders) {
      folders.push({ value: f.path, label: f.name, count: f.all.length, depth, path: f.path })
      walk(f, depth + 1)
    }
  }
  walk(tree, 0)
  return {
    results: LAST_RESULT_FILTERS.map((r) => ({ value: r, label: LAST_RESULT_LABELS[r], count: results.filter((x) => x === r).length, depth: 0 })),
    folders,
    tags: testTags(tests).map((tag) => ({ value: tag, label: tag, count: tests.filter((t) => t.tags.includes(tag)).length, depth: 0 }))
  }
}

/** What a dimension is set to, in a few words: "Any", the one value, or "3 selected". */
export function testFilterSummary(key: TestFilterKey, values: string[]): string {
  if (!values.length) return 'Any'
  if (values.length > 1) return `${values.length} selected`
  return key === 'results' ? LAST_RESULT_LABELS[values[0] as LastResult] : key === 'folders' ? folderLabel(values[0]) : values[0]
}

/** A folder filter covers the folder and everything below it; the top level covers only its own files. */
export function inFolder(file: string, folder: string): boolean {
  const own = testFolder(file)
  return folder === '' ? own === '' : own === folder || own.startsWith(folder + '/')
}

export function filterTests(tests: TestCase[], filters: TestFilters, latest: ReturnType<typeof latestResults>): TestCase[] {
  return tests.filter(
    (t) =>
      matchesTest(t, filters.query) &&
      (filters.folders.length === 0 || filters.folders.some((f) => inFolder(t.file, f))) &&
      (filters.tags.length === 0 || t.tags.some((tag) => filters.tags.includes(tag))) &&
      (filters.results.length === 0 || filters.results.includes(lastResultOf(t, latest)))
  )
}

/** Matches the title path, file and tags ("@smoke"); every word must match. */
export function matchesTest(t: TestCase, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const haystack = [testTitlePath(t), t.file, ...t.tags.map((tag) => `@${tag}`)].join(' ').toLowerCase()
  return words.every((w) => haystack.includes(w))
}

/** Longer test blocks are cut here. */
const SNIPPET_LIMIT = 200

/**
 * The lines of a test in its file: from the `test(` line to the bracket closing it, found by
 * indentation (a best effort; the file itself is one click away). `start` is the 1-based line of the first one.
 */
export function testSnippet(text: string, line: number): { start: number; lines: string[] } {
  const all = text.split('\n')
  const first = Math.max(0, Math.min(line - 1, all.length - 1))
  const indent = all[first].match(/^\s*/)?.[0].length ?? 0
  const lines = [all[first]]
  for (let i = first + 1; i < all.length && lines.length < SNIPPET_LIMIT; i++) {
    const current = all[i]
    const own = current.match(/^\s*/)?.[0].length ?? 0
    const closes = current.trim() !== '' && own <= indent
    if (closes && !/^[})\]]/.test(current.trim())) break
    lines.push(current)
    // A wrapped signature ("}) => {") closes a bracket but opens the body: keep going.
    if (closes && !/[{([]$/.test(current.trim())) break
  }
  return { start: first + 1, lines }
}

/** Attachments shown as pictures in the batch view. */
export const isImage = (contentType: string) => contentType === 'image/png' || contentType === 'image/jpeg'
export const isVideo = (contentType: string) => contentType === 'video/webm' || contentType === 'video/mp4'
export const isTrace = (a: { name: string; path: string }) => a.name === 'trace' || a.path.endsWith('trace.zip')

/** How many runs of a batch ended each way. */
export function runCounts(batch: TestBatch): Record<TestRunStatus, number> {
  const counts: Record<TestRunStatus, number> = { pending: 0, running: 0, passed: 0, failed: 0, flaky: 0, skipped: 0, 'did-not-run': 0 }
  for (const run of batch.runs) counts[run.status]++
  return counts
}

/** Playwright's attempt statuses in plain words. */
export const ATTEMPT_STATUS_LABELS: Record<TestAttemptStatus, string> = {
  passed: 'Passed',
  failed: 'Failed',
  timedOut: 'Timed out',
  skipped: 'Skipped',
  interrupted: 'Interrupted'
}

/** The first line of the first error of a run that went wrong, for the row; '' when there is none. */
export function errorSummary(run: TestRun): string {
  const result = run.results.find((r) => r.outcome === 'unexpected' && r.errors.length) ?? run.results.find((r) => r.errors.length)
  const message = result?.errors[0]?.message ?? ''
  return message.split('\n').find((line) => line.trim())?.trim() ?? ''
}

/** How long the batch took so far, or in all. */
export function batchDuration(batch: TestBatch, now = Date.now()): number {
  return Math.max(0, (batch.finishedAt ?? now) - batch.createdAt)
}

/**
 * The verdict as one sentence for the top of the batch: "All 12 tests passed", "2 of 12 tests failed",
 * "Running 3 of 12 tests…". Failures count flaky ones as passed, like Playwright does.
 */
export function batchHeadline(batch: TestBatch): string {
  const total = batch.runs.length
  const counts = runCounts(batch)
  const tests = (n: number) => `${n} test${n === 1 ? '' : 's'}`
  if (batch.status === 'running') return total ? `Running ${tests(total)}… ${finishedRuns(batch)} done` : 'Starting…'
  if (batch.status === 'stopped') return `Stopped after ${finishedRuns(batch)} of ${tests(total)}`
  if (counts.failed > 0) return `${counts.failed} of ${tests(total)} failed`
  if (batch.status === 'errored') return total ? `${tests(total)} did not complete` : 'The tests did not run'
  if (!total) return 'No tests ran'
  const ran = total - counts.skipped - counts['did-not-run']
  if (ran === 0) return `${tests(total)} skipped`
  return ran === total ? `All ${tests(total)} passed` : `${tests(ran)} passed, ${total - ran} skipped`
}

/** The names Playwright projects usually have, written the way people do. */
const PROJECT_NAMES: Record<string, string> = {
  chromium: 'Chromium',
  chrome: 'Chrome',
  msedge: 'Edge',
  firefox: 'Firefox',
  webkit: 'WebKit',
  safari: 'Safari',
  'mobile chrome': 'Mobile Chrome',
  'mobile safari': 'Mobile Safari'
}

/** "Chromium" for "chromium"; other names are kept as written. */
export function projectLabel(project: string): string {
  return PROJECT_NAMES[project.toLowerCase()] ?? project
}

/** The describes around a run, minus any that only repeat its title (a lone test often sits in a describe named after it). */
export function runCrumbs(run: Pick<TestRun, 'describes' | 'title'>): string[] {
  const title = displayTitle(run)
  return run.describes.filter((d) => displayTitle({ title: d }) !== title)
}
