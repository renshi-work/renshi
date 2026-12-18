/**
 * What the agent reads of Testing: the tests, a batch, one result. Paths are absolute (pictures, videos, traces, output) or
 * from the session's folder (the code). No address of the site is ever in it: Testing does not know it.
 */
import type { BatchRow, BatchView, Cases, KeptFile, Problem, TestCase, TestResult, Try } from './types'
import { batchSummary, duration, groupFailures, resultLine } from './words'

/** Longest list of lines put in front of the agent at once. */
const MAX_LISTED = 300
/** Failures told in full in a batch; the others in one line each, read_test_result has them. */
const MAX_TOLD = 10

const titlePath = (t: { describes: string[]; title: string }) => [...t.describes, t.title].join(' › ')
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}\n…` : text)
const fence = (text: string) => ['```', text.replace(/```/g, "'''"), '```']

export function problemText(problem: Problem): string {
  return [
    `${problem.headline}${problem.line ? `. ${problem.line}` : ''}`,
    ...(problem.command ? [`To repair it, run: \`${problem.command}\``] : []),
    ...(problem.file ? [`In ${problem.file}${problem.at ? `:${problem.at}` : ''}`] : []),
    ...(problem.message ? ['', ...fence(cut(problem.message, 4000))] : [])
  ].join('\n')
}

/** The tests for the agent to pick from: one line each, with the id run_tests takes. */
export function casesText(cases: Cases, found: TestCase[], query?: string): string {
  const lines = [
    `# Playwright tests (${cases.config})`,
    query?.trim() ? `${found.length} of ${cases.tests.length} tests match "${query.trim()}".` : `${found.length} test${found.length === 1 ? '' : 's'}.`
  ]
  if (cases.stale) lines.push('A test file changed since they were listed: call list_test_cases with refresh: true to list them again.')
  if (cases.problem) lines.push('', '## They could not be listed again', problemText(cases.problem))
  if (cases.broken.length) lines.push('', '## Files that could not be read (their tests are left out)', ...cases.broken.map((b) => `- ${b.file}${b.line ? `:${b.line}` : ''}: ${b.message}`))
  const projects = [...new Set(cases.tests.flatMap((t) => t.projects))]
  if (projects.length > 1) lines.push(`Playwright projects: ${projects.join(', ')} (a test runs in each project it belongs to).`)
  if (found.length) lines.push('', 'id · test · place · tags')
  for (const t of found.slice(0, MAX_LISTED)) {
    const tags = t.tags.length ? ` · ${t.tags.map((tag) => `@${tag}`).join(' ')}` : ''
    const note = cases.notes[t.id] ? ` · ${cases.notes[t.id]}` : ''
    lines.push(`- ${t.id} · ${titlePath(t)} · ${t.file}:${t.line}${tags}${t.skipped ? ' · skipped' : ''}${note}`)
  }
  if (found.length > MAX_LISTED) lines.push(`- … and ${found.length - MAX_LISTED} more: narrow the query`)
  return lines.join('\n')
}

const who = (b: Pick<BatchRow, 'startedBy'>) => (b.startedBy === 'agent' ? 'an agent' : 'the user')

/** A batch in a list: "4 · All tests · 2 of 14 failed · on Staging · by the user". */
export const batchLine = (b: BatchRow) =>
  `- ${b.number} · ${b.name} · ${batchSummary(b)}${b.environment ? ` · on ${b.environment.name}` : ''} · by ${who(b)}${b.old ? ' · from before Testing was an app' : ''}`

export function batchesText(rows: BatchRow[]): string {
  if (!rows.length) return 'No test batch has run in this session.'
  const lines = ['# Test batches of this session, the latest first', 'number · name · how it went · environment · who started it']
  lines.push(...rows.slice(0, 50).map(batchLine))
  if (rows.length > 50) lines.push(`- … and ${rows.length - 50} older ones`)
  return lines.join('\n')
}

const fileLine = (label: string, file: KeptFile | undefined) => (file ? [`- ${label}: ${file.path}`] : [])

/** The files of a try, by path: pictures first. */
function filesOf(t: Try): string[] {
  return [
    ...t.pictures.map((p) => `- Picture: ${p.path}`),
    ...t.videos.map((v) => `- Video: ${v.path}`),
    ...fileLine('Trace (open it with `npx playwright show-trace <file>`)', t.trace),
    ...fileLine('The page as text when it failed', t.outline),
    ...t.files.map((f) => `- ${f.name}: ${f.path}`)
  ]
}

/** The last failed try of a result: what is told of it. */
const failedTry = (r: TestResult) => {
  for (const project of r.projects) {
    const tries = project.tries.filter((t) => t.verdict === 'failed' || t.verdict === 'timed-out')
    if (tries.length) return { project: project.name, attempt: tries.at(-1)! }
  }
  return undefined
}

/** A batch: how it went, each failure with its error and files, the rest in a line. */
export function batchText(view: BatchView, failures: TestResult[]): string {
  const lines = [
    `# Test batch ${view.number}: ${view.name}. ${batchSummary(view)}`,
    `Started by ${who(view)}${view.environment ? ` on the environment "${view.environment.name}"` : ''}${view.durationMs && view.durationMs >= 100 ? `, in ${duration(view.durationMs)}` : ''}.`,
    `- Command (from the session's folder): \`${view.command}\``,
    `- Everything Playwright printed: ${view.outputFile}`
  ]
  if (view.waitsFor) lines.push(`It waits for batch ${view.waitsFor} to end: both start the project's web server, so they take turns. It starts by itself.`)
  if (view.problem) lines.push('', view.status === 'not-started' ? '## No test ran' : '## What Playwright said', problemText(view.problem))
  if (view.changedSince) lines.push(`${view.changedSince} file${view.changedSince === 1 ? '' : 's'} of the session changed since it ran: its results may be old.`)
  const failed = view.results.filter((r) => r.verdict === 'failed')
  const told = new Map(failures.map((f) => [f.test.id, f]))
  for (const group of groupFailures(failed)) {
    lines.push('', `## ${group.results.length > 1 ? `${group.results.length} tests: ` : ''}${group.headline}`)
    for (const result of group.results) {
      const full = told.get(result.id)
      const line = resultLine(result)
      lines.push(`- ${titlePath(result)} (${result.file}:${result.line}, id ${result.id})${line && line !== group.headline ? `: ${line}` : ''}`)
      if (!full || group.results.indexOf(result) > 0) continue
      const last = failedTry(full)
      if (!last) continue
      const step = last.attempt.failedStep === undefined ? undefined : last.attempt.steps[last.attempt.failedStep]
      if (step) lines.push(`  At the step “${step.title}”${step.file ? ` (${step.file}:${step.line})` : ''}${last.project ? `, in ${last.project}` : ''}`)
      const message = last.attempt.failures[0]?.message
      if (message) lines.push('', ...fence(cut(message, 4000)))
      lines.push(...filesOf(last.attempt))
    }
  }
  if (failed.length > MAX_TOLD) lines.push('', `Only the first ${MAX_TOLD} failures are told in full: read_test_result has any test.`)
  const flaky = view.results.filter((r) => r.verdict === 'flaky')
  if (flaky.length) lines.push('', '## Passed on a later try', ...flaky.slice(0, MAX_LISTED).map((r) => `- ${titlePath(r)} (${r.file}:${r.line}): ${resultLine(r) ?? ''}`))
  const others = view.results.filter((r) => r.verdict !== 'failed' && r.verdict !== 'flaky')
  if (others.length && others.length < view.results.length) {
    lines.push('', '## Other tests')
    for (const r of others.slice(0, MAX_LISTED)) lines.push(`- ${r.verdict}: ${titlePath(r)} (${r.file}:${r.line})`)
    if (others.length > MAX_LISTED) lines.push(`- … and ${others.length - MAX_LISTED} more`)
  }
  if (view.status === 'waiting' || view.status === 'starting' || view.status === 'running') {
    lines.push('', `Still running. Call wait_for_test_batch with batch ${view.number} to wait for the end.`)
  }
  return lines.join('\n')
}

/** One test of a batch, whole: every try with its steps, error, code, output and files, and what changed since it passed. */
export function resultText(r: TestResult): string {
  const lines = [`# ${titlePath(r.test)}`, `${r.test.file}:${r.test.line} · batch ${r.batch.number} · ${r.test.verdict}${r.batch.environment ? ` · on ${r.batch.environment.name}` : ''}`]
  if (r.headline) lines.push(`Failure: ${r.headline}`)
  if (r.same) lines.push(`${r.same} other test${r.same === 1 ? '' : 's'} of the batch fail${r.same === 1 ? 's' : ''} the same way.`)
  if (r.change) {
    const files = r.change.files
    lines.push('', `It passed in this session on ${new Date(r.change.passedAt).toLocaleString('en-GB')}. ${files.length ? `Files changed since (what came after, not necessarily the cause):` : 'Nothing changed since.'}`)
    lines.push(...files.slice(0, 50).map((f) => `- ${f.status}: ${f.path}${f.added !== undefined ? ` (+${f.added} −${f.removed})` : ''}`))
  }
  for (const project of r.projects) {
    for (const t of project.tries) {
      lines.push('', `## ${project.name ? `${project.name}, ` : ''}${t.retry ? `try ${t.retry + 1}` : 'first try'}: ${t.verdict}, ${duration(t.durationMs)}`)
      if (t.steps.length) {
        lines.push('Steps:')
        t.steps.forEach((s, i) => lines.push(`${i + 1}. ${s.title}${s.durationMs >= 0 ? ` (${duration(s.durationMs)})` : ''}${s.failed ? ' — failed' : ''}${s.file ? ` · ${s.file}:${s.line}` : ''}${s.picture ? ` · picture ${s.picture}` : ''}`))
      }
      for (const failure of t.failures) lines.push('', `Failure: ${failure.headline}`, ...fence(cut(failure.message, 6000)))
      for (const excerpt of t.code) {
        lines.push('', `Code, ${excerpt.file}:${excerpt.from}${excerpt.failing ? ` (it failed at line ${excerpt.failing})` : ''}`, ...fence(excerpt.lines.map((l, i) => `${String(excerpt.from + i).padStart(4)}${excerpt.from + i === excerpt.failing ? ' >' : '  '} ${l}`).join('\n')))
      }
      if (t.browser?.console.length) lines.push('', 'Errors in the browser console:', ...t.browser.console.slice(0, 30).map((c) => `- ${c.text}${c.at ? ` (${c.at})` : ''}`))
      if (t.browser?.requests.length) lines.push('', 'Requests that failed:', ...t.browser.requests.slice(0, 30).map((q) => `- ${q.method} ${q.path}: ${q.status ?? q.failure ?? 'failed'}`))
      if (t.printed) lines.push('', 'What the test printed:', ...fence(cut(t.printed, 4000)))
      if (t.server) lines.push('', "What the project's server printed meanwhile:", ...fence(cut(t.server, 4000)))
      const files = filesOf(t)
      if (files.length) lines.push('', 'Files:', ...files)
    }
  }
  if (r.traceToRead) lines.push('', 'What the browser said is in the trace, not read yet: open the trace for it.')
  return lines.join('\n')
}

/** The pictures the agent sees: one per kind of failure, three at most. */
export function failurePictures(failures: TestResult[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const r of failures) {
    const key = r.projects.flatMap((p) => p.tries).find((t) => t.failures.length)?.failures[0]?.group ?? r.test.id
    const picture = failedTry(r)?.attempt.pictures[0]?.path
    if (!picture || seen.has(key)) continue
    seen.add(key)
    out.push(picture)
    if (out.length === 3) break
  }
  return out
}

/** The person's files of the first failure: its picture, video and trace. */
export function firstFailureFiles(failures: TestResult[]): { path: string; name: string }[] {
  const last = failures.map(failedTry).find(Boolean)?.attempt
  if (!last) return []
  return [
    ...(last.pictures[0] ? [{ path: last.pictures[0].path, name: 'Picture' }] : []),
    ...(last.videos[0] ? [{ path: last.videos[0].path, name: 'Video' }] : []),
    ...(last.trace ? [{ path: last.trace.path, name: 'Trace' }] : [])
  ]
}

export { MAX_TOLD }
