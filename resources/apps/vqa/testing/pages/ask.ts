/**
 * What Testing hands a chat, as items (`AppItemData`): a batch, tests, a failure, and the two asks ("Ask the agent to fix",
 * "Ask why"). The agent always gets everything of a failure, whatever the screen shows: the text of `agent-text.ts`, the
 * paths of the trace and output in it, the pictures and videos as files. Pure.
 */
import type { AppItemData } from '@renshi/app-sdk'
import { batchText, resultText } from '../agent-text'
import { batchPath } from '../paths'
import type { BatchView, Mark, TestCase, TestResult, Try } from '../types'
import { batchSummary } from '../words'

/** At most this many files go with an item (the SDK's limit). */
const MAX_FILES = 10

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)

/** The failed try a person looks at first: the last failed one of the first browser that failed. */
export function failedTry(result: Pick<TestResult, 'projects'>): Try | undefined {
  for (const project of result.projects) {
    const tried = [...project.tries].reverse().find((t) => t.verdict === 'failed' || t.verdict === 'timed-out')
    if (tried) return tried
  }
  return undefined
}

/** The picture and the video of each failure, then the other pictures: what the agent gets besides the text. */
function filesOf(failures: TestResult[]): Pick<AppItemData, 'files' | 'image'> {
  const tries = failures.map(failedTry).filter((t): t is Try => !!t)
  const first = tries.flatMap((t) => [t.pictures[0]?.path, t.videos[0]?.path])
  const rest = tries.flatMap((t) => t.pictures.slice(1).map((p) => p.path))
  const files = [...new Set([...first, ...rest].filter((p): p is string => !!p))].slice(0, MAX_FILES)
  const image = tries.find((t) => t.pictures[0])?.pictures[0]?.path
  return { ...(files.length && { files }), ...(image && { image }) }
}

/** A batch, as "Attach to the message" gives it: its card says how it went, a click opens it in Testing. */
export function batchItem(view: BatchView, failures: TestResult[]): AppItemData {
  const c = view.counts
  const meta = [c.failed && `${c.failed} failed`, c.passed + c.flaky && `${c.passed + c.flaky} passed`, c.skipped && `${c.skipped} skipped`].filter(Boolean).join(' · ')
  return {
    title: `Batch ${view.number}`,
    id: view.id,
    kind: c.failed ? `Batch · ${c.failed} ${plural(c.failed, 'failure', 'failures')}` : 'Batch',
    meta: meta || batchSummary(view),
    text: batchText(view, failures),
    path: batchPath(view.number),
    // The red dot on its pill.
    ...(c.failed && { problems: c.failed }),
    ...filesOf(failures)
  }
}

/** One test of a batch, whole. */
export function resultItem(result: TestResult): AppItemData {
  return {
    title: result.test.title,
    id: `${result.batch.id}:${result.test.id}`,
    kind: result.test.verdict === 'failed' ? 'Failed test' : 'Test',
    meta: result.headline ?? `Batch ${result.batch.number}`,
    text: resultText(result),
    path: batchPath(result.batch.number, result.test.id),
    ...(result.test.verdict === 'failed' && { problems: 1 }),
    ...filesOf([result])
  }
}

const shown = (t: Pick<TestCase, 'describes' | 'title'>) => [...t.describes.slice(-1), t.title].join(' › ')
const VERDICT_WORDS: Partial<Record<Mark['verdict'], string>> = { failed: 'failed', passed: 'passed', flaky: 'passed on a later try', skipped: 'skipped' }

/** Tests of the list, as ticked: their names and ids, and how each went last. */
export function testsItem(tests: TestCase[], marks: Record<string, Mark | undefined>): AppItemData {
  const said = (t: TestCase) => {
    const word = VERDICT_WORDS[marks[t.id]?.verdict ?? 'waiting']
    return word ? ` (${word}${marks[t.id]?.before ? ', before files changed' : ''})` : ''
  }
  return {
    title: tests.length === 1 ? tests[0].title : `${tests.length} test cases`,
    kind: tests.length === 1 ? 'Test' : 'Tests',
    meta: tests.slice(0, 4).map((t) => `${shown(t)}${said(t)}`).join(', ') + (tests.length > 4 ? `, and ${tests.length - 4} more` : ''),
    text: [
      `# ${tests.length === 1 ? 'A Playwright test' : `${tests.length} Playwright tests`} of this project`,
      'id · test · place · last result in this session',
      ...tests.map((t) => `- ${t.id} · ${[...t.describes, t.title].join(' › ')} · ${t.file}:${t.line}${said(t) || ' (not run in this session)'}`),
      '',
      'run_tests takes these ids; read_test_result has the last result of each.'
    ].join('\n'),
    path: '/cases'
  }
}

/** What the person asks of the agent about failures. */
export type Ask = 'fix' | 'why'

/**
 * "Ask the agent to fix" and "Ask why": the failures with what the person asks, as one item. `here` is the session's own
 * environment: a batch of another one sends its name along, the agent reproduces on its own.
 */
export function askItem(ask: Ask, failures: TestResult[], view?: BatchView, here?: string): AppItemData {
  const many = failures.length > 1
  const groups = failures.map((f) => failedTry(f)?.failures[0]?.group)
  const same = many && !!groups[0] && groups.every((g) => g === groups[0])
  const words =
    ask === 'why'
      ? `${many ? 'Why do these fail?' : 'Why does this fail?'} Don’t change anything yet.`
      : !failures.length
        ? 'This batch could not start. Find why and fix it.'
        : `${same ? 'These fail with the same error.' : many ? 'These tests fail.' : 'This test fails.'} Find why and fix ${many && !same ? 'them' : 'it'}. Change the ${plural(failures.length, 'test', 'tests')} only if ${plural(failures.length, 'it is', 'they are')} wrong, and say so.`
  const where = view?.environment ?? failures[0]?.batch.environment
  const elsewhere =
    where && here && where.name !== here
      ? `\n\n${many ? 'They' : 'It'} ran on ${where.name}, not on this session’s environment (${here}): reproduce on this session’s own, and say when a fix must be deployed before ${many ? 'they' : 'it'} can pass on ${where.name}.`
      : ''
  const details = view && (many || !failures.length) ? batchText(view, failures) : failures.map(resultText).join('\n\n')
  const title = !failures.length && view ? `Batch ${view.number}` : many ? `${failures.length} failed tests` : (failures[0]?.test.title ?? 'A failed test')
  return {
    title,
    kind: ask === 'why' ? 'Ask why' : 'Ask the agent to fix',
    meta: words,
    text: `${words}${elsewhere}\n\n${details}`,
    path: view ? batchPath(view.number) : failures[0] && batchPath(failures[0].batch.number, failures[0].test.id),
    ...filesOf(failures)
  }
}

/** "Ask the agent to turn them on": a project that keeps no picture or video of a failure. */
export const turnOnFilesItem = (): AppItemData => ({
  title: 'Pictures and videos of failures',
  kind: 'Ask the agent',
  meta: 'Keep a screenshot, a video and a trace when a test fails',
  text: 'The Playwright config keeps no picture or video when a test fails. Set `screenshot: \'only-on-failure\'`, `video: \'retain-on-failure\'` and `trace: \'retain-on-failure\'` in its `use`, the way this project writes its config, and say what you changed.',
  path: '/cases'
})
