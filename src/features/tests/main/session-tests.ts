import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import type { ChatId } from '../../../shared/core/ids'
import { isTestBatch, type TestAttachment, type TestBatch, type TestCase, type TestCaseSelection, type TestCatalog } from '../shared'
import { BatchProcess, batchFile } from './batch'
import type { AttachablesView } from '../../../main/attachables/kind'
import type { PlaywrightRunner } from './playwright'

/** What a session's tests need from the session. */
export interface TestsHost {
  /** The session's test batches and test case selections among its other Attachables (the core ledger's view). */
  attachables: TestsLedger
  /** The session's folder, where Playwright lists and runs. */
  cwd(): string
  /** The project's Playwright config, relative to `cwd` (the one chosen in Project settings, else the shallowest); unset without one. */
  config(): string | undefined
  /** The name of the environment the session runs against. */
  environment(): string | undefined
  /** Where our Playwright reporter is written (once per launch, shared by the sessions). */
  reporterDir: string
  /** Runs Playwright with the session's variables (`nodePlaywright` in the app, a fake in the tests). */
  runner: PlaywrightRunner
}

/**
 * The session's Attachables of kind `test-batch` and `test-cases` (the core ledger's view; this feature never sees the
 * others); `folder` = <session files folder>/<test-batches|test-cases>/<time>-<id>.
 */
export type TestsLedger = Pick<AttachablesView<TestBatch | TestCaseSelection>, 'list' | 'add' | 'changed' | 'folder'>

/**
 * A batch as the Testing app reads it, once it took the tests over (`AppSession.oldTestBatches` of the app SDK): the
 * same, read-only, its files' paths absolute and the chat that started it left out.
 */
export type KeptTestBatch = Omit<TestBatch, 'kind' | 'startedBy' | 'byAgent' | 'log'> & { startedBy: 'person' | 'agent'; output?: string }

/** Batches send their progress to the renderer at most this often. */
const UPDATE_MS = 300

/** Longest output sent to the Test Results tab. */
const LOG_MAX = 512 * 1024

/**
 * A session's Playwright tests (`session.tests`): the catalog Playwright lists in its folder, the batches it runs there
 * (one at a time) and the test cases attached to a message. A session slice: deleting a running batch stops it, and
 * so does deleting the session or quitting.
 */
export class SessionTests {
  /** The test cases Playwright listed last, and the listing in progress. */
  private catalog: TestCatalog | null = null
  private listing: Promise<TestCatalog> | null = null
  /** The batch running now, if any. */
  private running: BatchProcess | null = null

  /** Batches the app quit in the middle of are marked stopped (in place: saved with the session's next save). */
  constructor(private host: TestsHost) {
    for (const batch of this.batches) {
      if (batch.status !== 'running') continue
      batch.status = 'stopped'
      batch.error = 'The app quit while this batch was running.'
      for (const run of batch.runs) if (run.status === 'pending' || run.status === 'running') run.status = 'did-not-run'
    }
  }

  private get batches(): TestBatch[] {
    return this.host.attachables.list().filter(isTestBatch)
  }

  /** The Playwright config, or why there is none. */
  private config(): string {
    const config = this.host.config()
    if (!config) throw new Error('No Playwright config was found in this project.')
    return config
  }

  /** The last listing, when it is of the config in use: what `list()` answers without running Playwright. */
  listed(): TestCatalog | null {
    const config = this.host.config()
    return config && this.catalog?.config === config ? this.catalog : null
  }

  /** The test cases of the session's folder: the last listing for the same config unless `refresh`; one listing at a time. */
  async list(refresh = false): Promise<TestCatalog> {
    const config = this.config()
    if (!refresh && this.catalog?.config === config) return this.catalog
    if (!this.listing) {
      this.listing = this.host.runner
        .list(this.host.cwd(), config)
        .then((catalog) => (this.catalog = catalog))
        .finally(() => (this.listing = null))
    }
    return this.listing
  }

  /** Starts a batch of `caseIds` (all the tests when empty). `agent`: the chat whose agent asked for it. */
  async run(caseIds: string[], agent?: ChatId): Promise<TestBatch> {
    const busy = () => new Error(`Test batch #${this.running?.batch.number} is already running. Stop it first.`)
    if (this.running) throw busy()
    const catalog = await this.list()
    if (this.running) throw busy()
    const cases = caseIds.length ? catalog.tests.filter((t) => caseIds.includes(t.id)) : catalog.tests
    if (!cases.length) throw new Error(caseIds.length ? 'Those tests no longer exist. Refresh the list.' : 'There are no tests to run.')
    const ledger = this.host.attachables
    const id = randomUUID()
    const createdAt = Date.now()
    let timer: NodeJS.Timeout | null = null
    const runner = BatchProcess.start({
      id,
      dir: this.host.attachables.folder('test-batch', id, createdAt),
      createdAt,
      cwd: this.host.cwd(),
      config: catalog.config,
      cases,
      selected: caseIds.length > 0,
      number: Math.max(0, ...this.batches.map((b) => b.number)) + 1,
      environment: this.host.environment(),
      reporterDir: this.host.reporterDir,
      runner: this.host.runner,
      // Results arrive in bursts: send them at most a few times a second.
      update: () => {
        timer ??= setTimeout(() => {
          timer = null
          ledger.changed()
        }, UPDATE_MS)
      }
    })
    if (agent) Object.assign(runner.batch, { startedBy: agent, byAgent: true })
    this.running = runner
    ledger.add(runner.batch)
    ledger.changed()
    void runner.done.then(() => {
      if (timer) clearTimeout(timer)
      if (this.running === runner) this.running = null
      ledger.changed()
    })
    return runner.batch
  }

  /** Stops the running batch, if any. */
  stop() {
    this.running?.stop()
  }

  /** A batch by its number, once it ended or after `timeoutMs` (still running then), whichever comes first. */
  async waitForBatch(number: number, timeoutMs: number, signal: AbortSignal): Promise<TestBatch> {
    const batch = this.batches.find((b) => b.number === number)
    if (!batch) throw new Error(`There is no test batch #${number} in this session.`)
    const runner = this.running?.batch === batch ? this.running : null
    if (!runner) return batch
    let timer: NodeJS.Timeout | undefined
    let onAbort = () => {}
    await Promise.race([
      runner.done,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs)
        onAbort = () => resolve()
        signal.addEventListener('abort', onAbort, { once: true })
      })
    ])
    clearTimeout(timer)
    signal.removeEventListener('abort', onAbort)
    return batch
  }

  private batch(batchId: string): TestBatch {
    const batch = this.batches.find((b) => b.id === batchId)
    if (!batch) throw new Error('That test batch was deleted.')
    return batch
  }

  /**
   * The output of a batch's Playwright process so far: its last 512 KB, '' before it wrote any. Only that much is
   * read; a cut log starts at its next line, so no character is broken.
   */
  async log(batchId: string): Promise<string> {
    const batch = this.batch(batchId)
    let file
    try {
      file = await open(join(batch.dir, batch.log), 'r')
    } catch {
      return ''
    }
    try {
      const { size } = await file.stat()
      const start = Math.max(0, size - LOG_MAX)
      const buffer = Buffer.alloc(size - start)
      const { bytesRead } = await file.read(buffer, 0, buffer.length, start)
      let bytes = buffer.subarray(0, bytesRead)
      if (start > 0) {
        const line = bytes.indexOf(0x0a)
        // One line longer than the tail: past the continuation bytes of a split character, at least.
        let from = line + 1
        if (line === -1) while (from < bytes.length && (bytes[from] & 0xc0) === 0x80) from++
        bytes = bytes.subarray(from)
      }
      return bytes.toString('utf8')
    } catch {
      return ''
    } finally {
      await file.close()
    }
  }

  /**
   * The batches, as the Testing app reads them once it took the tests over: nothing changes in them. `output`: the number
   * of the one whose output (`log`) comes too. A file whose path leaves its batch's folder is left out.
   */
  async kept(output?: number): Promise<KeptTestBatch[]> {
    return Promise.all(
      this.batches.map(async (whole) => {
        const { kind: _kind, startedBy: _chat, byAgent, log: _log, runs, ...batch } = whole
        const moved = (a: TestAttachment): TestAttachment[] => {
          try {
            return [{ ...a, path: batchFile(whole, a.path) }]
          } catch {
            return []
          }
        }
        return {
          ...batch,
          startedBy: byAgent ? ('agent' as const) : ('person' as const),
          runs: runs.map((run) => ({
            ...run,
            results: run.results.map((r) => ({ ...r, attachments: r.attachments.flatMap(moved) }))
          })),
          ...(batch.number === output && { output: await this.log(batch.id) })
        }
      })
    )
  }

  /** Opens a trace of a batch (`file` relative to its folder) in Playwright's viewer. */
  openTrace(batchId: string, file: string): Promise<void> {
    const batch = this.batch(batchId)
    return this.host.runner.showTrace(this.host.cwd(), batch.config, batchFile(batch, file))
  }

  /** A file of a batch (relative to its folder), refusing paths that leave it. */
  file(batchId: string, file: string): string {
    return batchFile(this.batch(batchId), file)
  }

  /** Attaches test cases to the chat's next message; from a batch, each with its result there. */
  async attach(chatId: ChatId, caseIds: string[], batchId?: string): Promise<void> {
    if (!caseIds.length) return
    let cases: TestCaseSelection['cases']
    if (batchId) {
      const batch = this.batch(batchId)
      const known = new Map((this.catalog?.tests ?? []).map((t) => [t.id, t]))
      cases = batch.runs
        .filter((run) => caseIds.includes(run.caseId))
        .map((run) => {
          const test: TestCase = known.get(run.caseId) ?? {
            id: run.caseId,
            title: run.title,
            describes: run.describes,
            file: run.file,
            line: run.line,
            column: 1,
            tags: [],
            projects: run.results.map((r) => r.project).filter(Boolean)
          }
          return { test, run, batch: { id: batch.id, number: batch.number, dir: batch.dir } }
        })
    } else {
      const catalog = await this.list()
      cases = catalog.tests.filter((t) => caseIds.includes(t.id)).map((test) => ({ test }))
    }
    if (!cases.length) throw new Error('Those tests no longer exist. Refresh the list.')
    const id = randomUUID()
    const createdAt = Date.now()
    const dir = this.host.attachables.folder('test-cases', id, createdAt)
    const selection: TestCaseSelection = { kind: 'test-cases', id, dir, createdAt, cases }
    writeFileSync(join(dir, 'cases.json'), JSON.stringify(selection, null, 2))
    selection.capturedIn = chatId
    this.host.attachables.add(selection, chatId)
    this.host.attachables.changed()
  }

  /** An Attachable left the session (a session slice hook, called for every kind): a running batch deleted stops. */
  deleted(attachable: { kind: string; id: string }) {
    if (this.running?.batch.id === attachable.id) this.running.stop()
  }

  /** The session is deleted or the app quits: the running batch stops. */
  dispose() {
    this.running?.stop()
  }
}
