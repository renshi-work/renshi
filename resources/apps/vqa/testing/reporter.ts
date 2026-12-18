/**
 * What our reporter (`programs/reporter.cjs`) writes. The project's own Playwright loads it (every version from 1.40): plain
 * CommonJS, no import but Node's. It writes files and nothing on the screen, as the project's tests print there too.
 *
 * While it lists ($RENSHI_TESTING_LIST): the tests, the projects and the errors, in that file.
 * While it runs ($RENSHI_TESTING_DIR), in that folder:
 * - `events.ndjson`: a line per moment of the batch (`BatchEvent`). A try has a number, `n`;
 * - `results/<n>.json`: a try, whole (`RawTry`), and `results/<n>/` the files a test attached without a path;
 * - `live/<n>.ndjson`: the steps of the try as they come;
 * - `server.ndjson`: what the config's web server printed, with the time.
 *
 * Never written: what a test types in a field (it may be a password), nor the address of the site, only whether it is on this computer.
 */

export interface RawError {
  message: string
  file?: string
  line?: number
  stack?: string
}

interface TestRef {
  id: string
  project: string
}

interface RawProject {
  name: string
  testDir: string
  elsewhere: boolean
}

/** What the reporter writes when it lists. */
export interface RawListing {
  version?: string
  servers: number
  projects: RawProject[]
  tests: (TestRef & { title: string; describes: string[]; file: string; line: number; column: number; tags: string[]; skipped: boolean; code?: string })[]
  errors: RawError[]
}

export type BatchEvent =
  | { type: 'begin'; at: number; version: string; servers: number; projects: RawProject[]; tests: (TestRef & { title: string; describes: string[]; file: string; line: number })[] }
  | ({ type: 'test-begin'; n: number; retry: number; at: number } & TestRef)
  | ({
      type: 'test-end'
      n: number
      retry: number
      status: 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted'
      outcome: 'expected' | 'unexpected' | 'flaky' | 'skipped'
      durationMs: number
      /** Playwright tries it again. */
      again: boolean
      errors: RawError[]
    } & TestRef)
  | ({ type: 'error' } & RawError)
  | { type: 'end'; at: number; status: 'passed' | 'failed' | 'timedout' | 'interrupted' }

export interface RawStep {
  title: string
  subtitle?: string
  category: string
  startMs: number
  /** -1 when the test ended during it. */
  durationMs: number
  file?: string
  line?: number
  failed?: boolean
  steps?: RawStep[]
}

/** A try, as `results/<n>.json` has it. */
export interface RawTry extends TestRef {
  n: number
  retry: number
  status: Extract<BatchEvent, { type: 'test-end' }>['status']
  startedAt: number
  durationMs: number
  errors: RawError[]
  steps: RawStep[]
  code: { file: string; from: number; lines: string[]; failing?: number }[]
  printed: string
  files: { name: string; type: string; path: string }[]
}
