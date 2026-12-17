import { randomBytes } from 'node:crypto'
import { closeSync, openSync, readFileSync, readSync, realpathSync, rmSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { AppSession, JobEnd, SessionJob } from '@renshi/app-sdk/server'
import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import type { Catalog } from './catalog'
import { CannotRun, runProblem, type Host } from './host'
import { tailOf, type Listings } from './listing'
import { filtersFor, installedPlaywright, runCommand, shownCommand } from './playwright'
import { programPath } from './programs'
import type { BatchEvent, RawError, RawTry } from './reporter'
import { batches as batchTable, results as resultTable, type TryRow } from './schema'
import { tryOf } from './steps'
import { readsTraces } from './trace'
import type { BatchRow, BatchStatus, Counts, Problem, RunRequest, TestCase, Verdict } from './types'
import { batchName, browserProblem, firstLine, startProblem } from './words'

export type BatchRecord = typeof batchTable.$inferSelect
export type ResultRecord = typeof resultTable.$inferSelect

export const ACTIVE: BatchStatus[] = ['waiting', 'starting', 'running']
const isActive = (status: BatchStatus) => ACTIVE.includes(status)
const NOTHING: Counts = { total: 0, passed: 0, failed: 0, flaky: 0, skipped: 0, notRun: 0 }
const LOST: Problem = { kind: 'lost', headline: 'Renshi closed while it ran', line: 'The tests that had ended are kept.' }
/** How often the files Playwright writes are read. */
const READ_MS = 300

/** What a test comes to, from its tries in each Playwright project (`projects`: how many it runs in). One failure fails it. */
export function verdictOf(tries: TryRow[], projects: number): Pick<ResultRecord, 'verdict' | 'headline' | 'only' | 'group' | 'durationMs'> {
  const byProject = new Map<string, TryRow[]>()
  for (const t of tries) byProject.set(t.project, [...(byProject.get(t.project) ?? []), t])
  const ends = [...byProject].map(([name, list]) => {
    const last = list.at(-1)!
    const verdict: Verdict = last.again ? 'running' : last.verdict === 'passed' && list.some((t) => t.verdict === 'failed') ? 'flaky' : last.verdict
    return { name, verdict, durationMs: last.durationMs, failure: [...list].reverse().find((t) => t.verdict === 'failed') }
  })
  const of = (verdict: Verdict) => ends.filter((e) => e.verdict === verdict)
  const complete = ends.length >= projects && !of('running').length
  const verdict: Verdict = of('failed').length
    ? 'failed'
    : !ends.length
      ? 'waiting'
      : !complete
        ? 'running'
        : of('not-run').length
          ? 'not-run'
          : of('flaky').length
            ? 'flaky'
            : of('passed').length
              ? 'passed'
              : 'skipped'
  const shown = verdict === 'failed' || verdict === 'flaky' ? of(verdict)[0].failure : undefined
  const good = [...of('passed'), ...of('flaky')]
  return {
    verdict,
    headline: shown?.headline ?? null,
    group: shown?.group ?? null,
    only: verdict === 'failed' && complete && good.length ? of('failed').map((e) => e.name) : null,
    durationMs: ends.length ? Math.max(...ends.map((e) => e.durationMs ?? 0)) || null : null
  }
}

export function countsOf(results: Iterable<Pick<ResultRecord, 'verdict'>>): Counts {
  const counts = { ...NOTHING }
  const field: Partial<Record<Verdict, keyof Counts>> = { passed: 'passed', failed: 'failed', flaky: 'flaky', skipped: 'skipped', 'not-run': 'notRun' }
  for (const { verdict } of results) {
    counts.total++
    const name = field[verdict]
    if (name) counts[name]++
  }
  return counts
}

/** A batch that waits, starts or runs in this process. */
interface Live {
  row: BatchRecord
  session?: AppSession
  results: Map<string, ResultRecord>
  /** Tests Playwright ran that were not asked for: what the others need first (signing in), or neighbours of a same line. */
  extras: Map<string, ResultRecord>
  /** It is all the tests: one it finds and the list did not have is of this batch too. */
  open: boolean
  filters: string[]
  projects: Map<string, Set<string>>
  saved: boolean
  job?: SessionJob
  stopped: boolean
  offset: number
  rest: Buffer
  errors: RawError[]
  began: boolean
  ended?: 'passed' | 'failed' | 'timedout' | 'interrupted'
  /** Failures for a browser this computer does not have. */
  browsers: { problem?: Problem; tests: Set<string> }
  timer?: NodeJS.Timeout
  done: Promise<void>
  finish: () => void
}

/** Starts batches, follows them through the files our reporter writes, and keeps what they found. */
export function batches(host: Host, lists: Listings) {
  const { db } = host
  const live = new Map<string, Live>()
  const locks = new Map<string, Promise<unknown>>()

  /** One at a time in a session: which batch waits for which. */
  function alone<T>(session: string, work: () => Promise<T>): Promise<T> {
    const next = (locks.get(session) ?? Promise.resolve()).then(work, work)
    locks.set(
      session,
      next.catch(() => undefined)
    )
    return next
  }

  const save = (one: Live, changed: Iterable<ResultRecord> = []) => {
    if (!one.saved) return
    const { id, ...row } = one.row
    db.transaction((tx) => {
      tx.update(batchTable).set(row).where(eq(batchTable.id, id)).run()
      for (const r of changed) tx.insert(resultTable).values(r).onConflictDoUpdate({ target: [resultTable.batchId, resultTable.caseId], set: r }).run()
    })
  }

  /** The batch gets its number and its place in the list. */
  async function insert(one: Live) {
    const old = one.session ? (await host.oldBatches(one.session)).reduce((max, b) => Math.max(max, b.number), 0) : 0
    db.transaction((tx) => {
      const last = tx.select({ number: batchTable.number }).from(batchTable).where(eq(batchTable.sessionId, one.row.sessionId)).orderBy(desc(batchTable.number)).get()
      one.row.number = Math.max(old, last?.number ?? 0) + 1
      tx.insert(batchTable).values(one.row).run()
      for (const r of one.results.values()) tx.insert(resultTable).values(r).run()
    })
    one.saved = true
  }

  const resultOf = (batchId: string, test: Pick<TestCase, 'id' | 'title' | 'describes' | 'file' | 'line'>, position: number, code?: string): ResultRecord => ({
    batchId,
    caseId: test.id,
    position,
    title: test.title,
    describes: test.describes,
    file: test.file,
    line: test.line,
    verdict: 'waiting',
    headline: null,
    only: null,
    group: null,
    durationMs: null,
    tries: [],
    code: code ?? null
  })

  function create(row: BatchRecord, session?: AppSession): Live {
    let finish!: () => void
    const done = new Promise<void>((resolve) => (finish = resolve))
    const one: Live = { row, session, results: new Map(), extras: new Map(), open: false, filters: [], projects: new Map(), saved: false, stopped: false, offset: 0, rest: Buffer.alloc(0), errors: [], began: false, browsers: { tests: new Set() }, done, finish }
    live.set(row.id, one)
    return one
  }

  // ---- starting ----

  /** Which tests a request means, in the list of now. */
  function pick(session: AppSession, request: RunRequest, catalog: Catalog): { tests: TestCase[]; name: string } {
    const again = request.again === undefined ? undefined : find(session.id, request.again)
    if (request.again !== undefined && !again) throw new CannotRun({ kind: 'other', headline: `There is no batch ${request.again}` })
    let ids = request.tests
    let name = request.name
    if (again && !ids) {
      const kept = db.select().from(resultTable).where(eq(resultTable.batchId, again.id)).all()
      const wanted = request.only ? kept.filter((r) => r.verdict === request.only) : kept
      ids = wanted.map((r) => r.caseId)
      if (request.only) name ??= `${ids.length} ${request.only === 'failed' ? 'failed' : 'others'} of batch ${again.number}`
      // All tests, run again: those written since too.
      else if (again.name === 'All tests' || !ids.length) ids = undefined
    }
    if (!ids) return { tests: catalog.tests, name: name ?? 'All tests' }
    const set = new Set(ids)
    const tests = catalog.tests.filter((t) => set.has(t.id))
    if (!tests.length) throw new CannotRun({ kind: 'no-tests', headline: set.size === 1 ? 'This test is no longer in the code' : 'These tests are no longer in the code' })
    return { tests, name: name ?? batchName(tests, catalog.tests) }
  }

  function fill(one: Live, catalog: Catalog, request: RunRequest, session: AppSession) {
    const { tests, name } = pick(session, request, catalog)
    one.filters = filtersFor(realpathSync(session.folder), tests, catalog.tests, catalog.broken.map((b) => b.file))
    one.open = tests.length === catalog.tests.length
    one.results = new Map(tests.map((t, i) => [t.id, resultOf(one.row.id, t, i, catalog.code[t.id])]))
    Object.assign(one.row, { name, servers: catalog.servers, testDirs: catalog.testDirs, command: shownCommand(catalog.config, tests, catalog.tests), counts: countsOf(one.results.values()) })
    if (!one.saved) return
    db.delete(resultTable).where(eq(resultTable.batchId, one.row.id)).run()
    save(one, one.results.values())
  }

  /** Playwright starts. Rejects (a `CannotRun`) when it is refused or cannot. */
  async function launch(one: Live) {
    const { row } = one
    const session = one.session!
    const playwright = installedPlaywright(session.folder, row.config)
    if (!playwright) throw new CannotRun({ kind: 'not-installed', headline: 'Playwright is not installed in this folder', line: 'Install the dependencies of the project, then try again.' })
    row.mark = (await session.mark().catch(() => undefined)) ?? null
    const total = one.results.size
    const job = await session
      .run(
        runCommand(playwright, {
          config: row.config,
          reporter: programPath(host, 'reporter.cjs'),
          dir: row.dir,
          filters: one.filters,
          environment: lists.named(session, row.environmentId ?? undefined),
          title: one.open ? `Run all ${total} tests` : total === 1 ? `Run “${[...one.results.values()][0].title}”` : `Run ${total} tests`,
          // Renshi keeps a second one out too, should this process have died and left one running.
          key: row.servers ? 'web-server' : row.id,
          traceReader: row.startedBy === 'agent' && readsTraces(playwright.version) ? programPath(host, 'trace-reader.cjs') : undefined
        })
      )
      .catch((error) => {
        throw new CannotRun(runProblem(error))
      })
    one.job = job
    Object.assign(row, { jobId: job.id, startedAt: Date.now(), status: 'starting', waitsFor: null })
    if (one.stopped) job.stop()
  }

  function follow(one: Live) {
    save(one)
    one.timer = setInterval(() => readEvents(one), READ_MS)
    void one.job!.done.then((end) => {
      readEvents(one)
      finish(one, end)
    })
  }

  /** The one before it in the queue of those that start the project's server: it runs, or was asked for first. */
  const before = (one: Live) =>
    [...live.values()]
      .filter((o) => o !== one && o.saved && o.row.sessionId === one.row.sessionId && o.row.servers && isActive(o.row.status) && (o.job || !one.saved || o.row.number < one.row.number))
      .sort((a, b) => b.row.number - a.row.number)[0]

  /** Starts it, or has it wait its turn. `insert` first for the person, who sees the row at once; after the answer for an agent. */
  async function begin(one: Live) {
    const go = async () => {
      if (one.stopped) return finish(one)
      const other = one.row.servers ? before(one) : undefined
      if (other) {
        Object.assign(one.row, { status: 'waiting', waitsFor: other.row.number })
        if (!one.saved) await insert(one)
        return save(one)
      }
      await launch(one)
      if (!one.saved) await insert(one)
      follow(one)
    }
    await (one.row.servers ? alone(one.row.sessionId, go) : go())
  }

  /** The next that waits starts; the others wait for it. */
  function next(sessionId: string) {
    void alone(sessionId, async () => {
      const queue = [...live.values()].filter((o) => o.row.sessionId === sessionId && o.row.servers && o.saved && isActive(o.row.status)).sort((a, b) => a.row.number - b.row.number)
      if (queue.some((o) => o.row.status !== 'waiting')) return
      for (const one of queue) {
        try {
          await launch(one)
          return follow(one)
        } catch (error) {
          fail(one, error)
        }
      }
    })
  }

  const fail = (one: Live, error: unknown) => {
    one.row.problem = error instanceof CannotRun ? error.problem : runProblem(error)
    finish(one)
  }

  /**
   * Starts a batch. For a person it is there at once ("Starting…") and says itself when it could not start; for an agent
   * the call waits until Playwright was allowed to start, and rejects when it was not: no batch then.
   */
  async function start(session: AppSession, request: RunRequest, startedBy: BatchRow['startedBy']): Promise<BatchRecord> {
    recover(session.id)
    const again = request.again === undefined ? undefined : find(session.id, request.again)
    const config = lists.configOf(session)
    if (!config) throw new CannotRun({ kind: 'no-config', headline: 'This project has no Playwright tests yet' })
    const own = session.environments.find((e) => e.session)
    const environment = startedBy === 'agent' && !request.environment && !again ? (own ?? lists.environmentOf(session)) : lists.environmentOf(session, request.environment ?? again?.environmentId)
    const id = `${new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')}-${randomBytes(3).toString('hex')}`
    const one = create(
      {
        id,
        sessionId: session.id,
        number: 0,
        name: request.name ?? 'All tests',
        status: 'starting',
        environmentId: environment?.id ?? null,
        // One environment goes without saying.
        environmentName: session.environments.length > 1 ? (environment?.name ?? null) : null,
        startedBy,
        createdAt: Date.now(),
        startedAt: null,
        finishedAt: null,
        config,
        command: '',
        servers: false,
        waitsFor: null,
        counts: NOTHING,
        problem: null,
        mark: null,
        elsewhere: false,
        testDirs: [],
        dir: join(session.filesDir, 'batches', id),
        jobId: null
      },
      session
    )
    if (startedBy === 'agent') {
      try {
        // The tests of another environment are not listed for an agent: it would be asked twice for one batch.
        const kept = lists.kept(session, environment?.id, config)
        const catalog = kept?.data && !kept.problem && !(await lists.stale(session, kept)) ? kept.data : await lists.current(session, own?.id ?? environment?.id, config)
        fill(one, catalog, request, session)
        await begin(one)
        return one.row
      } catch (error) {
        if (!one.saved) live.delete(id)
        throw error
      }
    }
    const kept = lists.kept(session, environment?.id, config)?.data
    if (kept) fill(one, kept, request, session)
    await insert(one)
    void (async () => {
      try {
        const catalog = await lists.current(session, environment?.id, config)
        if (catalog !== kept && !one.stopped) fill(one, catalog, request, session)
        await begin(one)
      } catch (error) {
        fail(one, error)
      }
    })()
    return one.row
  }

  // ---- following ----

  /** What the reporter wrote since the last look. */
  function readEvents(one: Live) {
    const chunks: Buffer[] = [one.rest]
    try {
      const file = openSync(join(one.row.dir, 'events.ndjson'), 'r')
      try {
        for (;;) {
          const buffer = Buffer.alloc(64 * 1024)
          const length = readSync(file, buffer, 0, buffer.length, one.offset)
          if (!length) break
          one.offset += length
          chunks.push(buffer.subarray(0, length))
        }
      } finally {
        closeSync(file)
      }
    } catch {
      return
    }
    if (chunks.length === 1) return
    const data = Buffer.concat(chunks)
    // The last line may still be being written. A newline byte is never inside a UTF-8 character.
    const end = data.lastIndexOf(0x0a)
    one.rest = data.subarray(end + 1)
    const changed = new Set<ResultRecord>()
    for (const line of data.subarray(0, Math.max(0, end)).toString('utf8').split('\n')) {
      if (!line) continue
      try {
        apply(one, JSON.parse(line) as BatchEvent, changed)
      } catch {
        /* a line cut when the process was killed */
      }
    }
    one.row.counts = countsOf(one.results.values())
    save(one, changed)
  }

  function testOf(one: Live, id: string, test?: Pick<TestCase, 'id' | 'title' | 'describes' | 'file' | 'line'>): ResultRecord | undefined {
    const known = one.results.get(id) ?? one.extras.get(id)
    if (known || !test) return known
    const into = one.open ? one.results : one.extras
    const result = resultOf(one.row.id, test, one.results.size + one.extras.size)
    into.set(id, result)
    return result
  }

  function apply(one: Live, event: BatchEvent, changed: Set<ResultRecord>) {
    const { row } = one
    switch (event.type) {
      case 'begin': {
        const used = new Set(event.tests.map((t) => t.project))
        const folder = one.session && realpathSync(one.session.folder)
        row.elsewhere = event.projects.some((p) => used.has(p.name) && p.elsewhere)
        row.servers = event.servers > 0
        if (folder) row.testDirs = [...new Set(event.projects.map((p) => relative(folder, p.testDir).split(sep).join('/')))]
        for (const test of event.tests) {
          const result = testOf(one, test.id, test)!
          if (one.results.has(test.id)) changed.add(result)
          one.projects.set(test.id, (one.projects.get(test.id) ?? new Set()).add(test.project))
        }
        return
      }
      case 'test-begin':
        one.began = true
        if (row.status === 'starting') row.status = 'running'
        break
      case 'error':
        return void one.errors.push(event)
      case 'end':
        return void (one.ended = event.status)
    }
    const result = testOf(one, event.id)
    if (!result) return
    const entry: TryRow = { n: event.n, project: event.project, retry: event.retry, verdict: 'running' }
    if (event.type === 'test-end') {
      entry.durationMs = event.durationMs
      entry.verdict = event.status === 'interrupted' ? 'not-run' : event.outcome === 'skipped' ? 'skipped' : event.outcome === 'unexpected' ? 'failed' : 'passed'
      if (event.again) entry.again = true
      if (entry.verdict === 'failed') {
        const failure = readTry(row.dir, event.n, event).failures[0]
        entry.headline = failure?.headline ?? 'It passed, but the code expects it to fail'
        entry.group = failure?.group
        const missing = event.errors.map((e) => browserProblem(e.message)).find(Boolean)
        if (missing) {
          one.browsers.problem ??= missing
          one.browsers.tests.add(event.id)
        }
      }
    }
    // Replaced, never changed in place: what was handed out stays what it was.
    result.tries = [...result.tries.filter((t) => t.n !== event.n), entry]
    Object.assign(result, verdictOf(result.tries, one.projects.get(event.id)?.size ?? 1))
    if (one.results.has(event.id)) changed.add(result)
  }

  // ---- ending ----

  function finish(one: Live, end?: JobEnd, lost = false) {
    const { row } = one
    if (!isActive(row.status)) return
    clearInterval(one.timer)
    const changed = new Set<ResultRecord>()
    for (const result of one.results.values()) {
      if (result.verdict !== 'waiting' && result.verdict !== 'running') continue
      // Cut off while it ran, or never begun: no verdict, whatever its other browsers said.
      result.tries = result.tries.map((t) => (t.verdict === 'running' ? { ...t, verdict: 'not-run' } : t))
      result.verdict = 'not-run'
      changed.add(result)
    }
    // What the tests need first failed (signing in): it is the failure of this batch, and can be opened.
    if (!one.stopped && [...one.results.values()].some((r) => r.verdict === 'not-run')) {
      for (const extra of one.extras.values()) {
        if (extra.verdict !== 'failed') continue
        one.results.set(extra.caseId, { ...extra, position: -1 })
        changed.add(one.results.get(extra.caseId)!)
      }
    }
    const message = one.errors.map((e) => e.message.trim()).join('\n\n')
    const failed = [...one.results.values()].filter((r) => r.verdict === 'failed')
    const passed = [...one.results.values()].some((r) => r.verdict === 'passed' || r.verdict === 'flaky')
    if (lost) Object.assign(row, { status: 'stopped', problem: LOST })
    else if (one.stopped || end?.stopped) row.status = 'stopped'
    else if (row.problem) row.status = 'not-started'
    else if (one.ended === 'timedout') Object.assign(row, { status: 'timed-out', problem: message && { kind: 'other', headline: firstLine(message), message } })
    else if (!one.began) Object.assign(row, { status: 'not-started', problem: startProblem(message || tailOf(join(row.dir, 'output.log')) || end?.error || `Playwright ended with code ${end?.code} and said nothing`, row.config) })
    else if (failed.length && !passed && failed.every((r) => one.browsers.tests.has(r.caseId))) {
      Object.assign(row, { status: 'not-started', problem: one.browsers.problem })
      for (const result of failed) {
        Object.assign(result, { verdict: 'not-run', headline: null, group: null, only: null })
        changed.add(result)
      }
    } else if (one.ended === undefined || one.ended === 'interrupted') row.status = 'interrupted'
    else if (failed.length) row.status = 'failed'
    else if (message || end?.code) {
      const problem: Problem = message ? { kind: 'other', headline: firstLine(message), message } : { kind: 'other', headline: `Playwright ended with code ${end!.code}`, message: tailOf(join(row.dir, 'output.log')) }
      Object.assign(row, { status: 'failed', problem })
    } else row.status = 'passed'
    row.problem ||= null
    row.waitsFor = null
    row.finishedAt = Date.now()
    row.counts = countsOf(one.results.values())
    save(one, changed)
    live.delete(row.id)
    one.finish()
    if (row.servers) next(row.sessionId)
  }

  /** Stops a batch: Playwright ends its tests first, as with Ctrl-C. One that waits ends at once. */
  async function stop(session: AppSession, number: number) {
    recover(session.id)
    const row = find(session.id, number)
    const one = row && live.get(row.id)
    if (!one) return
    one.stopped = true
    if (one.row.status === 'waiting') finish(one)
    else one.job?.stop()
    await one.done
  }

  // ---- a process that died ----

  const recovered = new Set<string>()
  /**
   * Batches that run for the database and not in this process are what another one left: they end, with what their tests had
   * written. Looked for at a session's first use, as Renshi also loads this code to look at it.
   */
  function recover(sessionId: string) {
    if (recovered.has(sessionId)) return
    recovered.add(sessionId)
    lose(db.select().from(batchTable).where(and(eq(batchTable.sessionId, sessionId), inArray(batchTable.status, ACTIVE))).all())
  }
  function lose(rows: BatchRecord[]) {
    for (const row of rows) {
      if (live.has(row.id)) continue
      const one = create(row)
      one.saved = true
      one.results = new Map(db.select().from(resultTable).where(eq(resultTable.batchId, row.id)).all().map((r) => [r.caseId, r]))
      readEvents(one)
      finish(one, undefined, true)
    }
  }
  /** Renshi lost these commands, this process running or not. */
  function jobsLost(ids: string[]) {
    if (!ids.length) return
    for (const row of db.select().from(batchTable).where(and(inArray(batchTable.jobId, ids), inArray(batchTable.status, ACTIVE))).all()) {
      const one = live.get(row.id)
      if (one) finish(one, undefined, true)
      else lose([row])
    }
  }

  // ---- keeping ----

  const find = (sessionId: string, number: number) => db.select().from(batchTable).where(and(eq(batchTable.sessionId, sessionId), eq(batchTable.number, number))).get()
  const resultsOf = (batchId: string) => db.select().from(resultTable).where(eq(resultTable.batchId, batchId)).orderBy(asc(resultTable.position)).all()

  function remove(session: AppSession, number: number) {
    const row = find(session.id, number)
    if (!row) return
    if (live.has(row.id)) throw new Error('Stop this batch before deleting it.')
    db.delete(resultTable).where(eq(resultTable.batchId, row.id)).run()
    db.delete(batchTable).where(eq(batchTable.id, row.id)).run()
    try {
      rmSync(row.dir, { recursive: true, force: true })
    } catch {
      // An app that may only write its own data cannot delete there: the files go with the session.
    }
  }

  /** The session was deleted, its files and commands with it: its batches go too. */
  function forget(sessionId: string) {
    for (const one of live.values()) {
      if (one.row.sessionId !== sessionId) continue
      clearInterval(one.timer)
      live.delete(one.row.id)
      one.finish()
    }
    const ids = db.select({ id: batchTable.id }).from(batchTable).where(eq(batchTable.sessionId, sessionId)).all().map((b) => b.id)
    if (ids.length) db.delete(resultTable).where(inArray(resultTable.batchId, ids)).run()
    db.delete(batchTable).where(eq(batchTable.sessionId, sessionId)).run()
    recovered.delete(sessionId)
    locks.delete(sessionId)
  }

  /** Until it ends, or `signal`, or so many ms. */
  async function wait(sessionId: string, number: number, ms: number, signal?: AbortSignal) {
    const row = find(sessionId, number)
    const one = row && live.get(row.id)
    if (!one) return
    let timer: NodeJS.Timeout | undefined
    await Promise.race([
      one.done,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms)
        signal?.addEventListener('abort', () => resolve(), { once: true })
      })
    ])
    clearTimeout(timer)
  }

  return { start, stop, remove, forget, wait, find, resultsOf, recover, jobsLost }
}
export type Batches = ReturnType<typeof batches>

/** A try as the pages read it; what the event said when its file is gone. */
export function readTry(dir: string, n: number, event?: Extract<BatchEvent, { type: 'test-end' }>) {
  let raw: RawTry | undefined
  try {
    raw = JSON.parse(readFileSync(join(dir, 'results', `${n}.json`), 'utf8')) as RawTry
  } catch {
    if (event) raw = { ...event, startedAt: 0, steps: [], code: [], printed: '', files: [] }
  }
  if (!raw) throw new Error('What this test left is no longer on this computer.')
  return tryOf(raw)
}
