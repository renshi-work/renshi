/**
 * The tests feature's types, moved out of src/shared/types.ts (restructure plan, decision 21).
 */
import type { ChatId } from '../../../shared/core/ids'

/** Playwright found in a project: its config files, relative to the project folder, shallowest first. */
export interface ProjectTests {
  framework: 'playwright'
  configs: string[]
}

/**
 * A test found in the session's code: one `test()` call, as Playwright lists it. Every Playwright
 * project it runs in is collapsed into one case.
 */
export interface TestCase {
  /** Stable across listings and worktrees: a hash of the file and the title path (never the line). */
  id: string
  title: string
  /** `describe` titles around the test, outermost first. */
  describes: string[]
  /** Relative to the session's folder. */
  file: string
  line: number
  column: number
  /** Without the "@". */
  tags: string[]
  /** Playwright projects it runs in (empty when the config has no named projects). */
  projects: string[]
  /** Marked `test.skip` / `test.fixme` in every project. */
  skipped?: boolean
}

/** The test cases of a session's folder, from `playwright test --list`. */
export interface TestCatalog {
  /** Playwright config used, relative to the session's folder. */
  config: string
  tests: TestCase[]
  /** Named Playwright projects of the config. */
  projects: string[]
  listedAt: number
  /** Errors Playwright reported while loading the config or the spec files. */
  errors: string[]
}

/** How one attempt of a test ended, as Playwright reports it. */
export type TestAttemptStatus = 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted'

/** The verdict of one test case in a batch. */
export type TestRunStatus = 'pending' | 'running' | 'passed' | 'failed' | 'flaky' | 'skipped' | 'did-not-run'

export type TestBatchStatus = 'running' | 'passed' | 'failed' | 'errored' | 'stopped'

export interface TestError {
  message: string
  /** Relative to the session's folder. */
  location?: { file: string; line: number; column: number }
}

/** A file Playwright attached to a result: screenshot, video, trace, error context… */
export interface TestAttachment {
  name: string
  contentType: string
  /** Relative to the batch folder. */
  path: string
}

/** The last attempt of a test case in one Playwright project. */
export interface TestRunResult {
  /** Playwright project name; empty when the config has none. */
  project: string
  status: TestAttemptStatus
  /** Playwright's verdict over the attempts so far: `test.fail()` makes a failure expected. */
  outcome: 'expected' | 'unexpected' | 'flaky' | 'skipped'
  /** Retry number of this attempt (0: first try). */
  retry: number
  durationMs: number
  errors: TestError[]
  attachments: TestAttachment[]
}

/** One test case inside a batch: its verdict and the result in each project it ran in. */
export interface TestRun {
  caseId: string
  title: string
  describes: string[]
  file: string
  line: number
  status: TestRunStatus
  results: TestRunResult[]
}

/**
 * The unit of execution: the test cases selected at one moment, run together by one
 * `playwright test` process in the session's folder. Kept with its files (output log,
 * screenshots, traces) in <session files folder>/test-batches/.
 */
export interface TestBatch {
  kind: 'test-batch'
  id: string
  dir: string
  createdAt: number
  /** 1, 2, 3… within the session. */
  number: number
  /** The chat it was started from, when one was. */
  startedBy?: ChatId
  /** Started by that chat's agent (run_tests) rather than by the user. */
  byAgent?: boolean
  status: TestBatchStatus
  finishedAt?: number
  /** Playwright config, relative to the session's folder. */
  config: string
  /** Environment the session runs against, by name. */
  environment?: string
  /** The command, for display and to reproduce it. */
  command: string
  /** False when the whole suite was run. */
  selected: boolean
  runs: TestRun[]
  /** Why the batch errored before or outside the tests (config error, Playwright missing…). */
  error?: string
  /** Output of the Playwright process, inside `dir`. */
  log: string
}

/** Test cases handed to the agent, each with the result of a batch when it came from one. */
export interface TestCaseSelection {
  kind: 'test-cases'
  id: string
  /** Holds cases.json, the same data machine-readable. */
  dir: string
  createdAt: number
  /** Went out with a message (`Attachables.markSent`): kept from then on, even once that chat is deleted (see `Attachables.sweepDetached`). */
  sent?: true
  /** The chat it was captured in. */
  capturedIn?: ChatId
  cases: { test: TestCase; run?: TestRun; batch?: { id: string; number: number; dir: string } }[]
}
