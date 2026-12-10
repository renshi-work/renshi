import { join } from 'node:path'
import type { TestBatch, TestCase, TestCaseSelection, TestCatalog, TestRun, TestRunStatus } from '../shared'

/** What the agent reads about tests: attached batches and cases, the tools' answers, its briefing section. */

const titlePath = (t: { describes: string[]; title: string }) => [...t.describes, t.title].join(' › ')
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

/** Longest list of test lines put in front of the agent at once. */
const MAX_LISTED = 300

function resultLines(run: TestRun, dir: string): string[] {
  const lines: string[] = []
  for (const r of run.results) {
    const project = r.project ? ` [${r.project}]` : ''
    lines.push(`- Result${project}: ${r.status}${r.retry ? ` (retry ${r.retry})` : ''}, ${seconds(r.durationMs)}`)
    for (const e of r.errors) {
      lines.push('', '```', e.message.length > 4000 ? `${e.message.slice(0, 4000)}\n…` : e.message, '```')
      if (e.location) lines.push(`  at ${e.location.file}:${e.location.line}:${e.location.column}`)
    }
    for (const a of r.attachments) lines.push(`- ${a.name} (${a.contentType}): ${join(dir, a.path)}`)
  }
  return lines
}

const STATUS_ORDER: TestRunStatus[] = ['failed', 'flaky', 'did-not-run', 'running', 'pending', 'skipped', 'passed']

/** A batch as the agent sees it, appended to the user's message: failures in full, the rest listed. */
export function testBatchPrompt(b: TestBatch): string {
  const count = (s: TestRunStatus) => b.runs.filter((r) => r.status === s).length
  const summary = STATUS_ORDER.map((s) => [s, count(s)] as const)
    .filter(([, n]) => n)
    .map(([s, n]) => `${n} ${s}`)
    .join(', ')
  const lines = [
    `# Playwright test batch #${b.number}: ${b.status}`,
    `${b.byAgent ? 'You' : 'The user'} ran ${b.selected ? 'a selection of the tests' : 'the whole test suite'} in this folder${b.environment ? ` against the "${b.environment}" environment` : ''}: ${summary || 'no tests'}.`,
    `- Command (run from the session folder): \`${b.command}\``,
    `- Full output: ${join(b.dir, b.log)}`,
    `- Results, screenshots and traces (open a trace with \`playwright show-trace <file>\`): ${b.dir}`
  ]
  if (b.error) lines.push('', '## Runner error', '```', b.error, '```')
  const failing = b.runs.filter((r) => r.status === 'failed' || r.status === 'flaky')
  for (const run of failing) {
    lines.push('', `## ${run.status === 'failed' ? 'Failed' : 'Flaky'}: ${titlePath(run)}`, `- Test: ${run.file}:${run.line}`, ...resultLines(run, b.dir))
  }
  const others = b.runs.filter((r) => r.status !== 'failed' && r.status !== 'flaky')
  if (others.length) {
    lines.push('', '## Other tests')
    for (const run of others.slice(0, MAX_LISTED)) lines.push(`- ${run.status}: ${titlePath(run)} (${run.file}:${run.line})`)
    if (others.length > MAX_LISTED) lines.push(`- … and ${others.length - MAX_LISTED} more, in the full output`)
  }
  return lines.join('\n')
}

/** A batch for the agent's tools: the results, or the progress and how to keep waiting while it runs. */
export function batchResult(batch: TestBatch): string {
  const result = testBatchPrompt(batch)
  if (batch.status !== 'running') return result
  return `${result}\n\nStill running. Call wait_for_test_batch with batch ${batch.number} to wait for the end.`
}

/** Test cases for the agent to pick from: one line each, with the id run_tests takes. */
export function testCatalogMarkdown(catalog: TestCatalog, cases: TestCase[], query?: string): string {
  const lines = [
    `# Playwright tests (${catalog.config})`,
    query?.trim()
      ? `${cases.length} of ${catalog.tests.length} test cases match "${query.trim()}".`
      : `${cases.length} test case${cases.length === 1 ? '' : 's'}.`
  ]
  if (catalog.projects.length) lines.push(`Playwright projects: ${catalog.projects.join(', ')} (a case runs in each project it belongs to).`)
  if (catalog.errors.length) lines.push('', '## Errors while listing', ...catalog.errors.map((e) => `- ${e}`))
  if (cases.length) lines.push('', 'id · test · location · tags')
  for (const t of cases.slice(0, MAX_LISTED)) {
    const tags = t.tags.length ? ` · ${t.tags.map((tag) => `@${tag}`).join(' ')}` : ''
    lines.push(`- ${t.id} · ${titlePath(t)} · ${t.file}:${t.line}${tags}${t.skipped ? ' · skipped' : ''}`)
  }
  if (cases.length > MAX_LISTED) lines.push(`- … and ${cases.length - MAX_LISTED} more: narrow the query`)
  return lines.join('\n')
}

/** Test cases the user pointed the agent at, with their latest result when they came from a batch. */
export function testCasesPrompt(s: TestCaseSelection): string {
  const lines = [
    `# Test case${s.cases.length === 1 ? '' : 's'}`,
    `The user selected ${s.cases.length === 1 ? 'this Playwright test' : `these ${s.cases.length} Playwright tests`} in the code (paths are relative to the session folder; machine-readable copy: ${join(s.dir, 'cases.json')}).`
  ]
  for (const { test, run, batch } of s.cases) {
    lines.push('', `## ${titlePath(test)}`, `- Test: ${test.file}:${test.line}`)
    if (test.tags.length) lines.push(`- Tags: ${test.tags.map((t) => `@${t}`).join(' ')}`)
    if (test.projects.length) lines.push(`- Playwright projects: ${test.projects.join(', ')}`)
    if (run && batch) lines.push(`- Result in test batch #${batch.number}: ${run.status}`, ...resultLines(run, batch.dir))
  }
  return lines.join('\n')
}

/**
 * The briefing's "# Automated tests" (chats whose profile records results, in a project with a Playwright config):
 * run_tests when the user asks for a run, the shell for the agent's own quick checks. `browser`: the chat also has the
 * browser tools. Empty without a config.
 */
export function automatedTestsSection(config: string | undefined, cwd: string, browser: boolean): string {
  if (!config) return ''
  return `\n# Automated tests
The project has a Playwright test suite (config ${config}, relative to ${cwd}). The user sees its test cases in the Test Cases tab and every run, as a numbered test batch, in the Test Results tab.
- When the user asks to run tests (some, those of a feature, all of them), use the "qa" server: list_test_cases with a query (words of the titles, file names, @tags) to find them, then run_tests with their ids, or all: true for the whole suite. The batch runs with the session's environment and variables, and the user follows it live in Test Results. If it is still running when the call returns, call wait_for_test_batch. Then report what passed and, for each failure, what failed and whether it looks like a bug in the app or a problem in the test; look at the screenshots and traces it lists before deciding.
- For your own quick checks (a test you are writing or fixing, one run to see whether something works), you may run Playwright from the shell, e.g. \`npx playwright test --config=${config} <file>:<line>\`: the session's variables are in your environment. The user does not see those runs, so they never replace run_tests when the user asked for a run, and do not run the whole suite that way.${browser ? ' This is not the "other browser" the browser rules forbid.' : ''}
`
}
