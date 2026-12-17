import { createWriteStream, writeFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { isWindows, writeJsonAtomic } from '../../../main/platform'
import { keptFile } from '../../files/main'
import type { TestAttachment, TestBatch, TestBatchStatus, TestCase, TestError, TestRun, TestRunResult, TestRunStatus } from '../shared'
import { stripAnsi, testCaseId } from './catalog'
import type { PlaywrightRunner, TestProcess } from './playwright'
import { reporterPath, type ReporterEvent, type TestRef } from './reporter'
import { errorMessage } from '../../../shared/core/errors'

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

/** A Playwright file filter matching exactly `file` (absolute); on Windows either slash matches a separator. */
const fileRegex = (file: string) => (isWindows ? file.split(sep).map(escapeRegex).join('[\\\\/]') : escapeRegex(file))

/** The `playwright test` filters running exactly `cases`: `^<absolute file>$:<line>`, one per line. */
export const selectionFilters = (cwd: string, cases: Pick<TestCase, 'file' | 'line'>[]): string[] => [
  ...new Set(cases.map((c) => `^${fileRegex(resolve(cwd, c.file))}$:${c.line}`))
]

/** A run's verdict from its results in each project (strict: any failure fails it). */
function runStatus(results: TestRunResult[], started: boolean): TestRunStatus {
  if (!results.length) return started ? 'running' : 'pending'
  if (results.some((r) => r.outcome === 'unexpected')) return 'failed'
  // Cut off while it ran: no verdict. Playwright's outcome for it is 'skipped'.
  if (results.some((r) => r.status === 'interrupted')) return 'did-not-run'
  if (results.every((r) => r.outcome === 'skipped')) return 'skipped'
  if (results.some((r) => r.outcome === 'flaky')) return 'flaky'
  return 'passed'
}

/** What a new batch is made of. */
export interface BatchOptions {
  id: string
  /** Its folder, empty (the session's files folder's test-batches/<time>-<id>). */
  dir: string
  createdAt: number
  /** The session's folder, where Playwright runs. */
  cwd: string
  config: string
  cases: TestCase[]
  /** False: the whole suite. */
  selected: boolean
  number: number
  environment?: string
  env: Record<string, string>
  /** Where our reporter is written for Playwright to load. */
  reporterDir: string
  runner: PlaywrightRunner
  /** The batch changed (it is mutated in place); called in bursts, the caller throttles. */
  update: () => void
}

/**
 * One `playwright test` process running a batch. `update` is called whenever the batch changed; the batch object is
 * mutated in place.
 */
export class BatchProcess {
  private child: TestProcess | null = null
  private stopped = false
  /** How far the events file was read, and the start of a line not finished then (bytes, so a split character stays whole). */
  private eventsOffset = 0
  private eventsRest: Buffer = Buffer.alloc(0)
  private poll: NodeJS.Timeout | null = null
  private runnerErrors: string[] = []
  private endStatus: string | null = null
  private reading: Promise<void> = Promise.resolve()
  readonly done: Promise<void>
  private finish!: () => void

  private constructor(
    readonly batch: TestBatch,
    private cwd: string,
    private update: () => void
  ) {
    this.done = new Promise((resolve) => (this.finish = resolve))
  }

  /** Creates the batch (pending runs) and starts Playwright. */
  static start(opts: BatchOptions): BatchProcess {
    const { id, dir } = opts
    const filters = opts.selected ? selectionFilters(opts.cwd, opts.cases) : []
    const args = [
      'test',
      `--config=${opts.config}`,
      `--reporter=list,${reporterPath(opts.reporterDir)}`,
      `--output=${join(dir, 'output')}`,
      '--trace=retain-on-failure',
      ...filters
    ]
    const shown = ['npx', 'playwright', 'test', `--config=${opts.config}`, ...(opts.selected ? opts.cases.map((c) => `${c.file}:${c.line}`) : [])]
    const batch: TestBatch = {
      kind: 'test-batch',
      id,
      dir,
      createdAt: opts.createdAt,
      number: opts.number,
      status: 'running',
      config: opts.config,
      environment: opts.environment,
      command: [...new Set(shown)].join(' '),
      selected: opts.selected,
      runs: opts.cases.map((c) => ({ caseId: c.id, title: c.title, describes: c.describes, file: c.file, line: c.line, status: 'pending', results: [] })),
      log: 'output.log'
    }
    const process = new BatchProcess(batch, opts.cwd, opts.update)
    void process.spawn(opts.runner, args, opts.env)
    return process
  }

  private async spawn(runner: PlaywrightRunner, args: string[], env: Record<string, string>) {
    const { batch } = this
    const events = join(batch.dir, 'events.ndjson')
    writeFileSync(events, '')
    const log = createWriteStream(join(batch.dir, batch.log))
    let child: TestProcess
    try {
      child = await runner.start(this.cwd, batch.config, args, { ...env, RENSHI_TEST_EVENTS: events })
    } catch (err) {
      log.end()
      return this.end(null, errorMessage(err))
    }
    if (this.stopped) {
      child.stop()
      log.end()
      return this.end(null)
    }
    this.child = child
    child.pipe(log)
    this.poll = setInterval(() => void this.readEvents(), 400)
    child.onError((err) => this.runnerErrors.push(err.message))
    child.onClose((code) => {
      log.end()
      void this.readEvents().then(() => this.end(code))
    })
  }

  /** Stops Playwright gracefully (it reports the interrupted tests), then for good. */
  stop() {
    this.stopped = true
    this.child?.stop()
  }

  /** Reads the reporter's new events; calls are chained so none overlap. */
  private readEvents(): Promise<void> {
    this.reading = this.reading.then(() => this.readNewEvents())
    return this.reading
  }

  /** Reads what the reporter appended since the last read: only the new bytes, never the whole file again. */
  private async readNewEvents() {
    const chunks: Buffer[] = []
    try {
      const file = await open(join(this.batch.dir, 'events.ndjson'), 'r')
      try {
        for (;;) {
          const buffer = Buffer.alloc(64 * 1024)
          const { bytesRead } = await file.read(buffer, 0, buffer.length, this.eventsOffset)
          if (!bytesRead) break
          this.eventsOffset += bytesRead
          chunks.push(buffer.subarray(0, bytesRead))
        }
      } finally {
        await file.close()
      }
    } catch {
      return
    }
    if (!chunks.length) return
    const data = Buffer.concat([this.eventsRest, ...chunks])
    // The last line may still be being written. A newline byte never occurs inside a UTF-8 character.
    const end = data.lastIndexOf(0x0a)
    this.eventsRest = data.subarray(end + 1)
    if (end === -1) return
    for (const line of data.subarray(0, end).toString('utf8').split('\n')) {
      try {
        this.apply(JSON.parse(line) as ReporterEvent)
      } catch {
        /* not ours */
      }
    }
    this.update()
  }

  private runOf(ref: TestRef, create: boolean): TestRun | undefined {
    const file = relative(this.cwd, ref.file)
    const caseId = testCaseId(file, ref.describes, ref.title)
    let run = this.batch.runs.find((r) => r.caseId === caseId)
    // Running the whole suite: cases appear as Playwright finds them. A selection also runs
    // whatever shares a selected line (a describe, a loop); those results are left out.
    if (!run && create && !this.batch.selected) {
      run = { caseId, title: ref.title, describes: ref.describes, file, line: ref.line, status: 'pending', results: [] }
      this.batch.runs.push(run)
    }
    return run
  }

  private apply(event: ReporterEvent) {
    if (event.type === 'begin') {
      for (const ref of event.tests) this.runOf(ref, true)
    } else if (event.type === 'test-begin') {
      const run = this.runOf(event, true)
      if (!run) return
      if (run.status === 'pending') run.status = 'running'
    } else if (event.type === 'test-end') {
      const run = this.runOf(event, true)
      if (!run) return
      const result: TestRunResult = {
        project: event.project,
        status: event.status,
        outcome: event.outcome,
        retry: event.retry,
        durationMs: Math.round(event.duration),
        errors: event.errors.map((e): TestError => ({
          message: stripAnsi(e.message).trim(),
          location: e.location ? { ...e.location, file: relative(this.cwd, e.location.file) } : undefined
        })),
        attachments: event.attachments.map(
          (a): TestAttachment => ({ name: a.name, contentType: a.contentType, path: relative(this.batch.dir, a.path) })
        )
      }
      run.results = [...run.results.filter((r) => r.project !== event.project), result]
      run.status = runStatus(run.results, true)
    } else if (event.type === 'error') {
      this.runnerErrors.push(stripAnsi(event.message).trim())
    } else if (event.type === 'end') {
      this.endStatus = event.status
    }
  }

  private end(code: number | null, error?: string) {
    if (this.poll) clearInterval(this.poll)
    const { batch } = this
    for (const run of batch.runs) {
      if (run.status === 'pending' || run.status === 'running') {
        run.status = run.results.length ? runStatus(run.results, true) : 'did-not-run'
      }
    }
    const errors = [error, ...this.runnerErrors].filter((e): e is string => !!e)
    if (errors.length) batch.error = errors.join('\n\n')
    let status: TestBatchStatus
    if (this.stopped) status = 'stopped'
    else if (batch.runs.some((r) => r.status === 'failed')) status = 'failed'
    else if (errors.length || this.endStatus === 'timedout' || this.endStatus === 'interrupted' || code !== 0) status = 'errored'
    else if (batch.runs.some((r) => r.status === 'did-not-run')) status = 'errored'
    else status = 'passed'
    if (status === 'errored' && !batch.error) {
      batch.error = batch.runs.some((r) => r.status === 'did-not-run')
        ? 'Some selected tests did not run. See the output for details.'
        : `Playwright exited with code ${code}. See the output for details.`
    }
    batch.status = status
    batch.finishedAt = Date.now()
    writeJsonAtomic(join(batch.dir, 'batch.json'), batch, { space: 2 })
    this.update()
    this.finish()
  }
}

/** A file of a batch, refusing paths that leave its folder. */
export function batchFile(batch: TestBatch, file: string): string {
  return keptFile(batch.dir, file, 'the batch')
}
