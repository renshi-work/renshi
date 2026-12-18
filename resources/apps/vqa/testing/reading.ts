import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { AppSession, ChangedFile } from '@renshi/app-sdk/server'
import { and, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import { ACTIVE, type Batches, type BatchRecord, type ResultRecord } from './batches'
import { touchesTests, type Catalog } from './catalog'
import type { Host } from './host'
import type { Listings } from './listing'
import { installedPlaywright } from './playwright'
import { programPath } from './programs'
import type { RawTry } from './reporter'
import { batches as batchTable, results as resultTable, sessions, type TryRow } from './schema'
import { oldResult, oldRow, oldView } from './old'
import { liveTry, serverOutput, tryOf } from './steps'
import { readsTraces, readTraceCommand, traceFacts } from './trace'
import type { BatchRow, BatchView, Cases, Change, History, Mark, Marks, MissingVariables, ResultRow, TestResult, Try, Verdict } from './types'
import { variablesOf } from './variables'

const read = (file: string) => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}
const linesOf = (file: string) => read(file)?.split('\n').filter(Boolean) ?? []
const set = <T>(value: T | null): T | undefined => value ?? undefined

export function rowOf(b: BatchRecord): BatchRow {
  return {
    id: b.id,
    number: b.number,
    name: b.name,
    status: b.status,
    environment: b.environmentName ? { id: set(b.environmentId), name: b.environmentName } : undefined,
    startedBy: b.startedBy,
    createdAt: b.createdAt,
    finishedAt: set(b.finishedAt),
    durationMs: b.finishedAt && b.startedAt ? b.finishedAt - b.startedAt : undefined,
    counts: b.counts,
    waitsFor: set(b.waitsFor),
    problem: set(b.problem)
  }
}

const resultRowOf = (r: ResultRecord): ResultRow => ({
  id: r.caseId,
  title: r.title,
  describes: r.describes,
  file: r.file,
  line: r.line,
  verdict: r.verdict,
  headline: set(r.headline),
  only: set(r.only),
  group: set(r.group),
  durationMs: set(r.durationMs)
})

const byCase = and(eq(resultTable.batchId, batchTable.id))

/** Everything the pages and the agent read. Only `readTrace` runs something. */
export function reading(host: Host, lists: Listings, runs: Batches) {
  const { db } = host

  // ---- what changed ----

  const asked = new Map<string, Promise<ChangedFile[]>>()
  /** What changed in the folder since a mark. Asked once while a question runs: a page with ten batches asks ten times at once. */
  function changedSince(session: AppSession, mark: string): Promise<ChangedFile[]> {
    const key = `${session.id} ${mark}`
    const known = asked.get(key)
    if (known) return known
    const files = session
      .changedSince(mark)
      .then((list) => list ?? [])
      .catch(() => [])
      .finally(() => asked.delete(key))
    asked.set(key, files)
    return files
  }

  /**
   * The changes that can make a batch's results old. Which tests a file touches is unknown, so any counts. But what a session
   * changes does not reach a site on another computer: there, only the tests themselves.
   */
  async function changesSince(session: AppSession, batch: Pick<BatchRecord, 'mark' | 'elsewhere' | 'config' | 'testDirs'>): Promise<ChangedFile[]> {
    if (!batch.mark) return []
    const files = await changedSince(session, batch.mark)
    return batch.elsewhere ? files.filter((f) => touchesTests(batch, f.path)) : files
  }

  // ---- the tests ----

  async function cases(session: AppSession): Promise<Cases> {
    runs.recover(session.id)
    const config = lists.configOf(session)
    const picked = lists.environmentOf(session)
    const environment = { picked: picked?.id, list: session.environments }
    const none = { listing: false, stale: false, tests: [], notes: {}, broken: [], environment }
    if (!config) return { ...none, state: 'none' }
    const row = lists.kept(session, picked?.id, config)
    const listing = lists.listing(session, picked?.id, config)
    if (!row) return { ...none, state: 'unlisted', listing, config }
    const data = row.data
    return {
      state: row.problem ? 'failed' : 'listed',
      listing,
      stale: await lists.stale(session, row),
      config,
      listedAt: row.listedAt,
      tests: data?.tests ?? [],
      notes: data ? notes(session.id, data) : {},
      broken: data?.broken ?? [],
      problem: set(row.problem),
      environment
    }
  }

  function notes(sessionId: string, catalog: Catalog): Cases['notes'] {
    const known = new Set(db.select().from(sessions).where(eq(sessions.id, sessionId)).get()?.known)
    const last = new Map(
      db
        .select({ id: resultTable.caseId, code: resultTable.code, at: sql<number>`max(${batchTable.number})`.mapWith(Number) })
        .from(resultTable)
        .innerJoin(batchTable, byCase)
        .where(and(eq(batchTable.sessionId, sessionId), ne(resultTable.verdict, 'not-run')))
        .groupBy(resultTable.caseId)
        .all()
        .map((r) => [r.id, r.code])
    )
    const out: Cases['notes'] = {}
    for (const { id } of catalog.tests) {
      if (last.has(id)) {
        const code = last.get(id)
        if (code && catalog.code[id] && code !== catalog.code[id]) out[id] = 'changed'
      } else if (!known.has(id)) out[id] = 'new'
    }
    return out
  }

  /** The latest result of each test on the environment picked. */
  async function marks(session: AppSession): Promise<Marks> {
    runs.recover(session.id)
    const environment = lists.environmentOf(session)?.id
    const last = db
      .select({ id: resultTable.caseId, verdict: resultTable.verdict, batch: batchTable.id, number: sql<number>`max(${batchTable.number})`.mapWith(Number) })
      .from(resultTable)
      .innerJoin(batchTable, byCase)
      .where(and(eq(batchTable.sessionId, session.id), environment ? eq(batchTable.environmentId, environment) : isNull(batchTable.environmentId), ne(resultTable.verdict, 'not-run')))
      .groupBy(resultTable.caseId)
      .all()
    const used = [...new Set(last.map((r) => r.batch))]
    const rows = used.length ? db.select().from(batchTable).where(inArray(batchTable.id, used)).all() : []
    const old = new Set((await Promise.all(rows.map(async (b) => ((await changesSince(session, b)).length ? b.id : '')))).filter(Boolean))
    const marks: Record<string, Mark> = {}
    for (const r of last) {
      const verdict = r.verdict as Mark['verdict']
      marks[r.id] = { verdict, batch: r.number, ...((verdict === 'passed' || verdict === 'flaky') && old.has(r.batch) && { before: true }) }
    }
    const active = db.select().from(batchTable).where(and(eq(batchTable.sessionId, session.id), inArray(batchTable.status, ACTIVE))).orderBy(desc(batchTable.number)).all()
    return { marks, active: active.map(rowOf) }
  }

  /** The variables the tests read that are declared in Renshi and have no value on the environment picked. */
  async function missingVariables(session: AppSession): Promise<MissingVariables | undefined> {
    const config = lists.configOf(session)
    if (!config) return undefined
    const environment = lists.environmentOf(session)
    const empty = (await session.variables(lists.named(session, environment?.id))).filter((v) => !v.set).map((v) => v.name)
    if (!empty.length) return undefined
    const data = lists.kept(session, environment?.id, config)?.data
    const asks = new Set(variablesOf(session.folder, config, data?.testDirs ?? [], [...new Set(data?.tests.map((t) => t.file))]))
    const names = empty.filter((name) => asks.has(name))
    return names.length ? { names, environment: environment?.name, environmentId: environment?.id } : undefined
  }

  // ---- the batches ----

  /** The session's batches, the latest first, those of before Testing was an app last. */
  async function list(session: AppSession): Promise<BatchRow[]> {
    runs.recover(session.id)
    const own = db.select().from(batchTable).where(eq(batchTable.sessionId, session.id)).orderBy(desc(batchTable.number)).all()
    const old = (await host.oldBatches(session)).map(oldRow).sort((a, b) => b.number - a.number)
    return [...own.map(rowOf), ...old]
  }

  /** A batch of before Testing was an app, when `number` is not one of its own. */
  async function oldBatch(session: AppSession, number: number, output = false) {
    if (runs.find(session.id, number)) return undefined
    return (await host.oldBatches(session, output ? number : undefined)).find((b) => b.number === number)
  }

  function found(session: AppSession, number: number): BatchRecord {
    runs.recover(session.id)
    const row = runs.find(session.id, number)
    if (!row) throw new Error(`There is no batch ${number} in this session.`)
    return row
  }

  async function batch(session: AppSession, number: number): Promise<BatchView> {
    const old = await oldBatch(session, number)
    if (old) return oldView(old)
    const row = found(session, number)
    const changed = ACTIVE.includes(row.status) ? 0 : (await changesSince(session, row)).length
    return { ...rowOf(row), config: row.config, command: row.command, outputFile: join(row.dir, 'output.log'), results: runs.resultsOf(row.id).map(resultRowOf), changedSince: changed || undefined }
  }

  /** What Playwright printed: a batch's Output. */
  const output = async (session: AppSession, number: number): Promise<string> => {
    const old = await oldBatch(session, number, true)
    const text = old ? (old.output ?? '') : (read(join(found(session, number).dir, 'output.log')) ?? '')
    return text.length > 200_000 ? `…\n${text.slice(-200_000)}` : text
  }

  // ---- one result ----

  const rawTry = (dir: string, n: number): RawTry | undefined => {
    const text = read(join(dir, 'results', `${n}.json`))
    return text ? (JSON.parse(text) as RawTry) : undefined
  }

  function tryAt(row: BatchRecord, entry: TryRow, server: string[]): Try {
    const raw = rawTry(row.dir, entry.n)
    if (raw) return tryOf(raw, serverOutput(server, raw.startedAt, raw.startedAt + raw.durationMs), traceFacts(row.dir, entry.n))
    const steps = linesOf(join(row.dir, 'live', `${entry.n}.ndjson`))
    const one = liveTry(steps, entry.retry, row.startedAt ?? row.createdAt, Date.now())
    return entry.verdict === 'running' ? one : { ...one, verdict: entry.verdict === 'failed' ? 'failed' : 'not-run', durationMs: entry.durationMs ?? 0 }
  }

  /**
   * The tries of a result whose trace has facts nobody read yet: of each browser the last failed one, else its last (a
   * passing test has a trace too: Testing runs with `--trace=on`, so its steps show the page), three at most.
   */
  function traces(row: BatchRecord, result: ResultRecord): number[] {
    const version = installedPlaywrightVersion(row)
    if (!version || !readsTraces(version)) return []
    const failed = new Map<string, number>()
    const last = new Map<string, number>()
    for (const t of result.tries) {
      last.set(t.project, t.n)
      if (t.verdict === 'failed') failed.set(t.project, t.n)
    }
    return [...last].map(([project, n]) => failed.get(project) ?? n).slice(0, 3).filter((n) => !traceFacts(row.dir, n) && rawTry(row.dir, n)?.files.some((f) => f.name === 'trace'))
  }
  const folders = new Map<string, string>()
  const installedPlaywrightVersion = (row: BatchRecord) => {
    const folder = folders.get(row.sessionId)
    return folder ? installedPlaywright(folder, row.config)?.version : undefined
  }

  async function change(session: AppSession, row: BatchRecord, result: ResultRecord): Promise<Change | undefined> {
    const good: Verdict[] = ['passed', 'flaky']
    const passed = good.includes(result.verdict)
      ? row
      : db
          .select({ batch: batchTable })
          .from(resultTable)
          .innerJoin(batchTable, byCase)
          .where(
            and(
              eq(batchTable.sessionId, session.id),
              eq(resultTable.caseId, result.caseId),
              inArray(resultTable.verdict, good),
              row.environmentId ? eq(batchTable.environmentId, row.environmentId) : isNull(batchTable.environmentId),
              sql`${batchTable.number} < ${row.number}`
            )
          )
          .orderBy(desc(batchTable.number))
          .get()?.batch
    if (!passed) return undefined
    const files = await changesSince(session, { ...passed, elsewhere: row.elsewhere || passed.elsewhere })
    return { passedAt: passed.createdAt, files: files.map((f) => ({ ...f, at: statSync(join(session.folder, f.path), { throwIfNoEntry: false })?.mtimeMs })) }
  }

  async function result(session: AppSession, number: number, id: string): Promise<TestResult> {
    folders.set(session.id, session.folder)
    const old = await oldBatch(session, number)
    if (old) return oldResult(old, id)
    const row = found(session, number)
    const all = runs.resultsOf(row.id)
    const mine = all.find((r) => r.caseId === id)
    if (!mine) throw new Error(`This test is not in batch ${number}.`)
    const server = linesOf(join(row.dir, 'server.ndjson'))
    const byProject = new Map<string, TryRow[]>()
    for (const t of mine.tries) byProject.set(t.project, [...(byProject.get(t.project) ?? []), t])
    const projects = [...byProject].map(([name, tries]) => {
      const last = tries.at(-1)!
      const verdict: Verdict = last.again ? 'running' : last.verdict === 'passed' && tries.some((t) => t.verdict === 'failed') ? 'flaky' : last.verdict
      return { name, verdict, tries: tries.map((t) => tryAt(row, t, server)) }
    })
    const { headline, ...test } = resultRowOf(mine)
    const view = rowOf(row)
    return {
      batch: { id: view.id, number: view.number, environment: view.environment, status: view.status, startedBy: view.startedBy },
      test,
      headline,
      projects: projects.sort((a, b) => Number(b.verdict === 'failed') - Number(a.verdict === 'failed')),
      change: await change(session, row, mine),
      same: mine.group && mine.verdict === 'failed' ? all.filter((r) => r.group === mine.group && r.verdict === 'failed').length - 1 : 0,
      ...(traces(row, mine).length && { traceToRead: true })
    }
  }

  const opening = new Map<string, Promise<void>>()
  /** Reads what the browser said, and the page at each step, from the trace of a failure. Once: what was read is kept. */
  async function readTrace(session: AppSession, number: number, id: string): Promise<void> {
    folders.set(session.id, session.folder)
    const row = found(session, number)
    const mine = runs.resultsOf(row.id).find((r) => r.caseId === id)
    const playwright = installedPlaywright(session.folder, row.config)
    if (!mine || !playwright) return
    await Promise.all(
      traces(row, mine).map((n) => {
        const key = `trace ${row.id} ${n}`
        const now = opening.get(key)
        if (now) return now
        const work = session
          .run(readTraceCommand(playwright, { reader: programPath(host, 'trace-reader.cjs'), dir: row.dir, n, key }))
          .then((job) => job.done)
          .then(() => undefined)
          .finally(() => opening.delete(key))
        opening.set(key, work)
        return work
      })
    )
  }

  // ---- the past of a test ----

  function history(session: AppSession, id: string): History {
    const rows = db
      .select({ batch: batchTable, result: resultTable })
      .from(resultTable)
      .innerJoin(batchTable, byCase)
      .where(and(eq(batchTable.sessionId, session.id), eq(resultTable.caseId, id)))
      .orderBy(desc(batchTable.number))
      .limit(50)
      .all()
    const ended = rows.filter(({ result: r }) => ['passed', 'failed', 'flaky'].includes(r.verdict)).slice(0, 10)
    const last = ended[0]?.result.verdict
    // Passed and failed on the same code, on the same environment: the test or the app does not always do the same.
    const wavers = ended.some(({ batch: a, result: r }) => r.verdict === 'flaky' || ended.some(({ batch: b, result: o }) => a.mark && a.mark === b.mark && a.environmentId === b.environmentId && o.verdict !== r.verdict))
    return {
      trend: !last ? 'unknown' : wavers ? 'flaky' : last === 'failed' ? 'failing' : 'passing',
      results: rows.map(({ batch: b, result: r }) => ({
        batch: b.number,
        at: b.createdAt,
        verdict: r.verdict,
        environment: set(b.environmentName),
        headline: set(r.headline),
        durationMs: set(r.durationMs)
      }))
    }
  }

  return { cases, marks, missingVariables, list, batch, output, result, readTrace, history, found }
}
export type Reading = ReturnType<typeof reading>
