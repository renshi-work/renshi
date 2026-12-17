/**
 * What the Testing app's server, its tools and its pages hand each other. Made for 1,000 tests: the tree (`Cases`) is
 * read when the tests are listed, the signs beside them (`Marks`) each time something moved, one result whole when it is opened.
 */
import type { AppSession, ChangedFile } from '@renshi/app-sdk/server'

export type { ChangedFile }

/** One `test()` of the code; the Playwright projects (browsers) it runs in are collapsed into it. */
export interface TestCase {
  /** A hash of its file and title path, never of its line: it stays the same when the code above it changes. */
  id: string
  title: string
  /** The `describe` groups around it, outermost first. */
  describes: string[]
  /** From the session's folder, with `/`. */
  file: string
  line: number
  /** Without the "@". */
  tags: string[]
  projects: string[]
  /** The code skips it, in every project. */
  skipped?: boolean
}

/** Why tests could not be listed, or a batch could not start, in words. */
export interface Problem {
  kind:
    | 'no-config'
    | 'not-installed'
    | 'browsers'
    | 'config'
    | 'port'
    | 'server'
    | 'no-tests'
    /** The person refused it. */
    | 'denied'
    /** Renshi or the app closed while it ran. */
    | 'lost'
    | 'other'
  /** "Port 3000 is already in use". */
  headline: string
  /** One quiet line after it: "The app did not start, so no test ran." */
  line?: string
  /** A command that repairs it: "npx playwright install chromium". */
  command?: string
  /** What Playwright said. */
  message?: string
  file?: string
  at?: number
}

/** A test file that could not be read: its tests are not listed, the others are. */
export interface BrokenFile {
  file: string
  line?: number
  message: string
}

/** The tree's data. `tests` are sorted by file and position. */
export interface Cases {
  /** `none`: no Playwright config here. `unlisted`: never listed, ask for it. `failed`: `problem` says why. */
  state: 'none' | 'unlisted' | 'listed' | 'failed'
  /** It lists now (`tests` are then the last ones). */
  listing: boolean
  /** A test file or the config changed since the list was made. */
  stale: boolean
  config?: string
  listedAt?: number
  tests: TestCase[]
  /** Added to the code in this session and never run, or changed in the code since they last ran. */
  notes: Record<string, 'new' | 'changed'>
  broken: BrokenFile[]
  problem?: Problem
  environment: EnvironmentChoice
}

export interface EnvironmentChoice {
  /** The one batches started here run against; undefined when the project has none. */
  picked?: string
  /** A picker shows from two on. */
  list: AppSession['environments']
}

/** A test's own verdict in a batch. */
export type Verdict = 'waiting' | 'running' | 'passed' | 'failed' | 'flaky' | 'skipped' | 'not-run'

/** The sign beside a test: its latest result on the picked environment, or what it does now. Absent = not run. */
export interface Mark {
  verdict: Exclude<Verdict, 'not-run'>
  /** Passed before files changed: the grey check. */
  before?: boolean
  /** The batch it comes from. */
  batch: number
}

/** The variables the tests read that are declared and have no value there: the one notice above the Run bar. */
export interface MissingVariables {
  names: string[]
  environment?: string
  /** Its id, for the dialog that adds the values. */
  environmentId?: string
}

export interface Marks {
  marks: Record<string, Mark>
  /** The batches waiting or running, the latest first. */
  active: BatchRow[]
}

/**
 * `starting`: Playwright was asked for and no test began. `waiting`: its turn comes after `waitsFor`. `timed-out`: the
 * config's own limit for a whole run. `interrupted`: Playwright stopped by itself or was cut from outside. `not-started`:
 * no test ran, `problem` says why and no test is blamed.
 */
export type BatchStatus = 'waiting' | 'starting' | 'running' | 'passed' | 'failed' | 'stopped' | 'timed-out' | 'interrupted' | 'not-started'

export interface Counts {
  total: number
  passed: number
  failed: number
  /** Passed on a later try. Also counted as passed by the words ("13 passed, 1 on its second try"). */
  flaky: number
  skipped: number
  notRun: number
}

/** A batch in a list. */
export interface BatchRow {
  id: string
  /** 1, 2, 3… in the session, after the batches of before Testing was an app. */
  number: number
  /** "All tests", "checkout / payment", "Tag @discount", "3 tests", "2 failed of batch 4", or the one test's title. */
  name: string
  status: BatchStatus
  /** `id` is unset for a batch of before, which kept only the name. */
  environment?: { id?: string; name: string }
  startedBy: 'person' | 'agent'
  createdAt: number
  finishedAt?: number
  /** From the first try to run to the end, without the time it waited. */
  durationMs?: number
  counts: Counts
  /** The batch it waits for. */
  waitsFor?: number
  problem?: Problem
  /** Kept by Renshi from before Testing was an app: read only. */
  old?: boolean
}

/** A test in a batch. */
export interface ResultRow {
  id: string
  title: string
  describes: string[]
  file: string
  line: number
  verdict: Verdict
  /** The failure in words, of its last try that failed. */
  headline?: string
  /** It fails in these browsers only, others pass. */
  only?: string[]
  /** The same failure as the others with this key. */
  group?: string
  durationMs?: number
}

/** A batch, opened. */
export interface BatchView extends BatchRow {
  config: string
  /** To type in a terminal, or to copy. */
  command: string
  /** Everything Playwright printed: an absolute path. */
  outputFile: string
  /** In the order of the list. */
  results: ResultRow[]
  /** How many files changed since; unset when none did, or when they do not reach what it tested. */
  changedSince?: number
}

/** A failure, taken apart. Only what Playwright's message says is there. */
export interface Failure {
  /** "The order total is €50.00, expected €45.00". */
  headline: string
  expected?: string
  found?: string
  /** As the code writes it: "getByTestId('order-total')". */
  element?: string
  waitedMs?: number
  /** Playwright's whole message, without colours. */
  message: string
  file?: string
  line?: number
  /** The same for two tests that fail for the same reason. */
  group: string
}

/** A step, and the chapter of the video it is. */
export interface Step {
  /** "Open the basket" when the code names it, else in words: "Click “Apply”". */
  title: string
  /** From the start of the try. */
  startMs: number
  /** -1 while it runs. */
  durationMs: number
  file?: string
  line?: number
  failed?: boolean
  /** Its moment in `Try.videos[0]`, in ms. */
  videoAt?: number
  /** The page when it ended, from the trace (`Try.browser`). */
  picture?: string
  steps?: Step[]
}

/** Lines of the code around what matters, numbered from `from`. */
export interface Excerpt {
  file: string
  from: number
  lines: string[]
  failing?: number
}

/** A file Playwright kept. Absolute path, inside the session's files. */
export interface KeptFile {
  name: string
  type: string
  path: string
}

/** What the trace says of the browser. */
export interface BrowserFacts {
  console: { text: string; at?: string }[]
  requests: { method: string; path: string; status?: number; failure?: string }[]
}

/** One try of a test in one browser. */
export interface Try {
  /** 0 for the first one. */
  retry: number
  verdict: 'passed' | 'failed' | 'timed-out' | 'skipped' | 'not-run' | 'running'
  startedAt: number
  durationMs: number
  steps: Step[]
  /** The place in `steps` of the one that failed. */
  failedStep?: number
  failures: Failure[]
  code: Excerpt[]
  /** What the test printed. */
  printed?: string
  /** What the project's server printed meanwhile, when its config lets it through (`webServer.stdout: 'pipe'`). */
  server?: string
  videos: (KeptFile & { fromMs: number })[]
  pictures: KeptFile[]
  trace?: KeptFile
  /** The page as a text outline when it failed. */
  outline?: KeptFile
  files: KeptFile[]
  browser?: BrowserFacts
}

export interface Change {
  /** The last time it passed on this environment before this result, or, when this one passed, itself. */
  passedAt: number
  /** `at`: when the file was last written; unset for a deleted one. */
  files: (ChangedFile & { at?: number })[]
}

/** One test's result, whole. */
export interface TestResult {
  batch: Pick<BatchRow, 'id' | 'number' | 'environment' | 'status' | 'startedBy' | 'old'>
  test: Omit<ResultRow, 'headline'>
  headline?: string
  /** One per browser, the failing ones first; a single one without a name when the config names none. */
  projects: { name: string; verdict: Verdict; tries: Try[] }[]
  /** Unset when it has not passed in this session on this environment. */
  change?: Change
  /** Other tests of the batch that fail for the same reason. */
  same: number
  /** The trace has facts not read yet: ask `readTrace`. */
  traceToRead?: boolean
}

/** A test's past in this session, the latest first. */
export interface PastResult {
  batch: number
  at: number
  verdict: Verdict
  environment?: string
  headline?: string
  durationMs?: number
}

export interface History {
  /** `passing` / `failing`: how it ends now. `flaky`: both came out of the same code, or it needs several tries. */
  trend: 'passing' | 'failing' | 'flaky' | 'unknown'
  results: PastResult[]
}

/** What Run takes. Without `tests`: everything. */
export interface RunRequest {
  tests?: string[]
  /** The environment's id; else the picked one. */
  environment?: string
  /** What a filter calls it: "Tag @discount". Else it is named after what it holds. */
  name?: string
  /** Again: this batch's tests, on its environment. */
  again?: number
  /** With `again`: only what failed, or only what did not run. */
  only?: 'failed' | 'not-run'
}
