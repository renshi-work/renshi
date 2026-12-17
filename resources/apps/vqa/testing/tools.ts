import type { AppSession, ToolContext } from '@renshi/app-sdk/server'
import { tool } from '@renshi/server'
import { z } from 'zod'
import { batchesText, batchText, casesText, failurePictures, firstFailureFiles, MAX_TOLD, resultText } from './agent-text'
import { findTestCases } from './catalog'
import { CannotRun } from './host'
import type { Testing } from './testing'
import type { BatchRow, BatchView, Cases, TestCase, TestResult } from './types'

/**
 * Testing's tools, the same for its pages and the agents (`mcp/tests.ts` names them for the agents). What the person does in
 * Testing, the agent can do; reading runs nothing, so it never asks.
 */

// At most 240 s a call: an HTTP client gives up on a response after 300 s (undici's default). The agent calls again.
const WAIT = z.number().int().min(0).max(240)
const BATCH = z.number().int().min(1).describe('The number of the batch in this session, as list_test_batches gives it')

/** The page that shows a batch, or one test of it: what the chat's row opens. */
export const batchPath = (number: number, test?: string) => `/batches/${number}${test ? `/${test}` : ''}`

const sessionOf = (context: ToolContext): AppSession => {
  if (!context.session) throw new Error('Testing works in a session: open it in a session’s tab.')
  return context.session
}

/** A batch with its failures read whole, the first ones. */
async function told(testing: Testing, session: AppSession, view: BatchView): Promise<{ view: BatchView; failures: TestResult[] }> {
  const failed = view.results.filter((r) => r.verdict === 'failed').slice(0, MAX_TOLD)
  const failures = await Promise.all(failed.map((r) => testing.reads.result(session, view.number, r.id)))
  return { view, failures }
}

const answerOf = ({ view, failures }: { view: BatchView; failures: TestResult[] }) => ({
  text: batchText(view, failures),
  images: failurePictures(failures),
  files: firstFailureFiles(failures),
  open: { label: 'Show in Testing', path: batchPath(view.number) }
})

export function toolsOf(testing: () => Testing) {
  const casesInput = z.object({
    query: z.string().optional().describe('Words to match, e.g. "login" or "@smoke"'),
    refresh: z.boolean().optional().describe('List the tests again, after adding or renaming some')
  })
  const list_test_cases = tool<typeof casesInput, { cases: Cases; found: TestCase[]; query?: string }>({
    title: 'List the test cases',
    description:
      "List the project's Playwright tests with the ids run_tests takes. Filter with a query: every word must be in the test's describe and title, its file or its tags (\"login\", \"checkout @smoke\"). Answers from the last listing while no test file changed.",
    input: casesInput,
    // Listing loads the config and every test file: the project's code runs.
    asks: 'command',
    async run({ query, refresh }, context): Promise<{ cases: Cases; found: TestCase[]; query?: string }> {
      const session = sessionOf(context)
      const { lists, reads } = testing()
      const before = await reads.cases(session)
      if (before.state === 'none') throw new CannotRun({ kind: 'no-config', headline: 'This project has no Playwright tests yet', line: 'Set them up with the testing set-up skill.' })
      if (refresh || before.state !== 'listed' || before.stale) {
        const picked = before.environment.picked
        await (refresh ? lists.list(session, picked) : lists.current(session, picked)).catch((error) => {
          // A list that cannot be made again leaves the last one, said with the reason.
          if (!(error instanceof CannotRun) || !before.tests.length || error.problem.kind === 'denied') throw error
        })
      }
      const cases = await reads.cases(session)
      return { cases, found: findTestCases(cases.tests, query), query }
    },
    forAgent: ({ cases, found, query }) => ({ text: casesText(cases, found, query) })
  })

  const runInput = z.object({
    caseIds: z.array(z.string()).optional().describe('Ids from list_test_cases'),
    all: z.boolean().optional().describe('Run every test instead of caseIds'),
    environment: z
      .string()
      .optional()
      .describe("The name of another of the project's environments, only when the user asks for it: the user is then asked. Without it, the session's own."),
    waitSeconds: WAIT.optional().describe('How long to wait for the results, 240 s (the most) by default; 0 returns at once')
  })
  const run_tests = tool<typeof runInput, { view: BatchView; failures: TestResult[] }>({
    title: 'Run tests',
    description:
      "Run tests of the project's Playwright suite as a test batch, on the session's environment and with its variables; the user follows it live in Testing. Use it whenever the user asks to run tests. Waits for the results (up to waitSeconds) and returns each failure with its error, step, code and the paths of its picture, video and trace. Batches run at the same time, except those whose config starts the project's web server: they take turns.",
    input: runInput,
    asks: 'command',
    async run({ caseIds, all, environment, waitSeconds }, context): Promise<{ view: BatchView; failures: TestResult[] }> {
      const session = sessionOf(context)
      const t = testing()
      const agent = context.caller.kind === 'agent'
      if (agent && !all && !caseIds?.length) throw new Error('Name the tests to run (caseIds from list_test_cases), or all: true.')
      const named = environment && session.environments.find((e) => e.name.toLowerCase() === environment.toLowerCase() || e.id === environment)
      if (environment && !named) throw new Error(`This project has no environment "${environment}": ${session.environments.map((e) => e.name).join(', ') || 'it has none'}.`)
      const row = await t.runs.start(session, { tests: all ? undefined : caseIds, environment: named ? named.id : undefined }, agent ? 'agent' : 'person')
      if (agent) await t.runs.wait(session.id, row.number, (waitSeconds ?? 240) * 1000, context.signal)
      return told(t, session, await t.reads.batch(session, row.number))
    },
    forAgent: answerOf
  })

  const waitInput = z.object({ batch: BATCH, timeoutSeconds: WAIT.optional().describe('How long to wait, 240 s (the most) by default') })
  const wait_for_test_batch = tool<typeof waitInput, { view: BatchView; failures: TestResult[] }>({
    title: 'Wait for a test batch',
    description: 'Wait for a test batch to end and return its results, or its progress when it still runs as the wait ends.',
    input: waitInput,
    readOnly: true,
    async run({ batch, timeoutSeconds }, context) {
      const session = sessionOf(context)
      const t = testing()
      t.reads.found(session, batch)
      await t.runs.wait(session.id, batch, (timeoutSeconds ?? 240) * 1000, context.signal)
      return told(t, session, await t.reads.batch(session, batch))
    },
    forAgent: answerOf
  })

  const listInput = z.object({})
  const list_test_batches = tool<typeof listInput, BatchRow[]>({
    title: 'List the test batches',
    description: "List this session's test batches, the latest first: number, name, how it went, environment, who started it.",
    input: listInput,
    readOnly: true,
    run: async (_input, context): Promise<BatchRow[]> => testing().reads.list(sessionOf(context)),
    forAgent: (rows) => ({ text: batchesText(rows) })
  })

  const batchInput = z.object({ batch: BATCH })
  const read_test_batch = tool<typeof batchInput, { view: BatchView; failures: TestResult[] }>({
    title: 'Read a test batch',
    description: 'Read a test batch of this session: each failure with its error, step, code and the paths of its files, and the other tests in a line each.',
    input: batchInput,
    readOnly: true,
    async run({ batch }, context) {
      const session = sessionOf(context)
      const t = testing()
      return told(t, session, await t.reads.batch(session, batch))
    },
    forAgent: answerOf
  })

  const stop_test_batch = tool<typeof batchInput, BatchView>({
    title: 'Stop a test batch',
    description: 'Stop a test batch that runs or waits. The tests that ended are kept; those cut off did not run.',
    input: batchInput,
    // It stops what the agent or the user started, and runs nothing: a change, never the project's code.
    asks: 'never',
    async run({ batch }, context): Promise<BatchView> {
      const session = sessionOf(context)
      const t = testing()
      t.reads.found(session, batch)
      await t.runs.stop(session, batch)
      return t.reads.batch(session, batch)
    },
    forAgent: (view) => ({ text: batchText(view, []) })
  })

  const resultInput = z.object({ batch: BATCH, test: z.string().describe('The id of the test, from read_test_batch or list_test_cases') })
  const read_test_result = tool<typeof resultInput, TestResult>({
    title: 'Read a test result',
    description:
      "Read one test of a batch whole: its steps, every try, the error, the code around the failing line, the browser's console errors and failed requests, what the test and the project's server printed, the files changed since it last passed, and the paths of its picture, video and trace.",
    input: resultInput,
    readOnly: true,
    run: async ({ batch, test }, context): Promise<TestResult> => testing().reads.result(sessionOf(context), batch, test),
    forAgent: (result) => ({
      text: resultText(result),
      images: result.projects
        .flatMap((p) => p.tries.flatMap((t) => t.pictures.map((f) => f.path)))
        .slice(0, 3),
      open: { label: 'Show in Testing', path: batchPath(result.batch.number, result.test.id) }
    })
  })

  return { list_test_cases, run_tests, wait_for_test_batch, list_test_batches, read_test_batch, stop_test_batch, read_test_result }
}
