import { join } from 'node:path'
import type { OldTestBatch } from '@renshi/app-sdk/server'
import type { BatchRow, BatchStatus, BatchView, Counts, KeptFile, Problem, ResultRow, TestResult, Try, Verdict } from './types'
import { batchName, failuresOf, firstLine, plain } from './words'

/**
 * The batches Renshi's built-in tests ran before Testing took them over (`AppSession.oldTestBatches`), shown as Testing's
 * own: read-only, never in the database. They kept the last try of each browser only, no steps, no code, no trace facts.
 */

type OldRun = OldTestBatch['runs'][number]
type OldResult = OldRun['results'][number]

const RUN_VERDICTS: Record<OldRun['status'], Verdict> = {
  pending: 'not-run',
  running: 'not-run',
  'did-not-run': 'not-run',
  passed: 'passed',
  failed: 'failed',
  flaky: 'flaky',
  skipped: 'skipped'
}

const tryVerdict = (r: OldResult): Try['verdict'] => (r.status === 'timedOut' ? 'timed-out' : r.status === 'interrupted' ? 'not-run' : r.status)
const projectVerdict = (r: OldResult): Verdict => (r.outcome === 'flaky' ? 'flaky' : r.status === 'timedOut' ? 'failed' : r.status === 'interrupted' ? 'not-run' : r.status)

const failures = (r: OldResult) => failuresOf(r.errors.map((e) => ({ message: e.message, ...(e.location && { file: e.location.file, line: e.location.line }) })))

function countsOf(runs: OldRun[]): Counts {
  const of = (...verdicts: Verdict[]) => runs.filter((r) => verdicts.includes(RUN_VERDICTS[r.status])).length
  return { total: runs.length, passed: of('passed'), failed: of('failed'), flaky: of('flaky'), skipped: of('skipped'), notRun: of('not-run') }
}

function statusOf(b: OldTestBatch): BatchStatus {
  if (b.status === 'errored' || b.status === 'running') return b.runs.some((r) => RUN_VERDICTS[r.status] !== 'not-run') ? 'interrupted' : 'not-started'
  return b.status
}

function problemOf(b: OldTestBatch): Problem | undefined {
  if (b.error) return { kind: 'other', headline: firstLine(plain(b.error)), message: plain(b.error) }
  return b.status === 'running' ? { kind: 'lost', headline: 'Renshi closed while it ran' } : undefined
}

export function oldRow(b: OldTestBatch): BatchRow {
  const problem = problemOf(b)
  return {
    id: b.id,
    number: b.number,
    name: batchName(b.selected ? b.runs.map((r) => ({ id: r.caseId, title: r.title, file: r.file, describes: r.describes })) : [], []),
    status: statusOf(b),
    ...(b.environment && { environment: { name: b.environment } }),
    startedBy: b.startedBy,
    createdAt: b.createdAt,
    ...(b.finishedAt && { finishedAt: b.finishedAt, durationMs: b.finishedAt - b.createdAt }),
    counts: countsOf(b.runs),
    ...(problem && { problem }),
    old: true
  }
}

/** A test's line in the batch: its first failure, and the browsers it fails in alone. */
function resultRowOf(run: OldRun): ResultRow {
  const verdict = RUN_VERDICTS[run.status]
  const failed = run.results.filter((r) => projectVerdict(r) === 'failed')
  const shown = verdict === 'failed' || verdict === 'flaky' ? failures((verdict === 'failed' ? failed : run.results.filter((r) => r.outcome === 'flaky'))[0] ?? run.results[0])[0] : undefined
  const good = run.results.filter((r) => ['passed', 'flaky'].includes(projectVerdict(r)))
  const durations = run.results.map((r) => r.durationMs)
  return {
    id: run.caseId,
    title: run.title,
    describes: run.describes,
    file: run.file,
    line: run.line,
    verdict,
    ...(shown && { headline: shown.headline, group: shown.group }),
    ...(verdict === 'failed' && good.length && failed.length && { only: failed.map((r) => r.project).filter(Boolean) }),
    ...(durations.length && { durationMs: Math.max(...durations) })
  }
}

export function oldView(b: OldTestBatch): BatchView {
  return { ...oldRow(b), config: b.config, command: b.command, outputFile: join(b.dir, 'output.log'), results: b.runs.map(resultRowOf) }
}

const kept = (a: OldResult['attachments'][number]): KeptFile => ({ name: a.name, type: a.contentType, path: a.path })

/** The one try Renshi kept of a browser, with its files sorted as Testing shows them. */
function tryOf(b: OldTestBatch, r: OldResult): Try {
  const files = r.attachments.map(kept)
  const trace = files.find((f) => f.name === 'trace')
  const outline = files.find((f) => f.name === 'error-context')
  const videos = files.filter((f) => f.type.startsWith('video/'))
  const pictures = files.filter((f) => f.type.startsWith('image/'))
  return {
    retry: r.retry,
    verdict: tryVerdict(r),
    startedAt: b.createdAt,
    durationMs: r.durationMs,
    steps: [],
    failures: failures(r),
    code: [],
    videos: videos.map((v) => ({ ...v, fromMs: 0 })),
    pictures,
    ...(trace && { trace }),
    ...(outline && { outline }),
    files: files.filter((f) => f !== trace && f !== outline && !videos.includes(f) && !pictures.includes(f))
  }
}

export function oldResult(b: OldTestBatch, id: string): TestResult {
  const run = b.runs.find((r) => r.caseId === id)
  if (!run) throw new Error(`This test is not in batch ${b.number}.`)
  const { headline, ...test } = resultRowOf(run)
  const row = oldRow(b)
  const all = b.runs.map(resultRowOf)
  const projects = run.results.map((r) => ({ name: r.project, verdict: projectVerdict(r), tries: [tryOf(b, r)] }))
  return {
    batch: { id: row.id, number: row.number, environment: row.environment, status: row.status, startedBy: row.startedBy, old: true },
    test,
    headline,
    projects: projects.sort((x, y) => Number(y.verdict === 'failed') - Number(x.verdict === 'failed')),
    same: test.group && test.verdict === 'failed' ? all.filter((r) => r.group === test.group && r.verdict === 'failed').length - 1 : 0
  }
}
