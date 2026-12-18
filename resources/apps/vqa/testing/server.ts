import type { SettingChoice, ToolContext } from '@renshi/app-sdk/server'
import { sessions } from '@renshi/server'
import { configsOf } from './catalog'
import { frameworkOf } from './frameworks'
import { testing } from './instance'
import { installedPlaywright, showTraceCommand } from './playwright'
import { rowOf } from './reading'
import type { BatchRow, BatchView, Cases, History, Marks, MissingVariables, RunRequest } from './types'

/**
 * What Testing's pages ask that the agents do not (the rest are the tools of `mcp/tests.ts`, which pages call too), and
 * what Renshi tells it. Every function's last argument is its context: the session of the tab the page is in.
 */

const sessionOf = (context: ToolContext | undefined) => {
  if (!context?.session) throw new Error('Testing works in a session: open it in a session’s tab.')
  return context.session
}

/** The tests, as last listed for the environment picked. Listing runs nothing: `listTests` does. */
export const cases = (context?: ToolContext): Promise<Cases> => testing().reads.cases(sessionOf(context))

/** Lists the tests again (Playwright loads the project's code). */
export async function listTests(context?: ToolContext): Promise<Cases> {
  const session = sessionOf(context)
  const t = testing()
  await t.lists.list(session, t.lists.environmentOf(session)?.id).catch(() => undefined)
  return t.reads.cases(session)
}

/** The sign beside each test, and the batches that run or wait. */
export const marks = (context?: ToolContext): Promise<Marks> => testing().reads.marks(sessionOf(context))

/** The one notice: variables the tests read that have no value on the environment picked. */
export const missingVariables = (context?: ToolContext): Promise<MissingVariables | undefined> => testing().reads.missingVariables(sessionOf(context))

/** The environment the next batches started here run against. */
export function pickEnvironment(id: string, context?: ToolContext): void {
  const session = sessionOf(context)
  if (!session.environments.some((e) => e.id === id)) throw new Error('This project has no such environment.')
  testing().lists.pickEnvironment(session, id)
}

/**
 * Starts a batch as the person does from a page: it is there at once ("Starting…") and says itself when it could not start.
 * The tool `run_tests` does the same for the agent; this one also takes what the pages name (a filter's name, run again).
 */
export async function run(request: RunRequest, context?: ToolContext): Promise<BatchRow> {
  return rowOf(await testing().runs.start(sessionOf(context), request, 'person'))
}

/** Another test framework the project uses instead of Playwright: "Vitest". */
export const framework = (context?: ToolContext): string | undefined => frameworkOf(sessionOf(context).folder)

/** Opens Playwright's trace viewer on the last trace a test of a batch kept. */
export async function openTrace(number: number, test: string, context?: ToolContext): Promise<void> {
  const session = sessionOf(context)
  const t = testing()
  const result = await t.reads.result(session, number, test)
  const trace = result.projects.flatMap((p) => [...p.tries].reverse()).find((x) => x.trace)?.trace
  if (!trace) throw new Error('This test kept no trace.')
  const playwright = installedPlaywright(session.folder, (await t.reads.batch(session, number)).config)
  if (!playwright) throw new Error('Playwright is not installed in this folder.')
  await session.run(showTraceCommand(playwright, trace.path))
}

/** A batch, its tests in a line each, read again while it runs. */
export const batch = (number: number, context?: ToolContext): Promise<BatchView> => testing().reads.batch(sessionOf(context), number)

/** What Playwright printed for a batch. */
export const output = (number: number, context?: ToolContext): Promise<string> => testing().reads.output(sessionOf(context), number)

/** What the browser said, from the trace of a failure, read once when it is opened. */
export const readTrace = (number: number, test: string, context?: ToolContext): Promise<void> => testing().reads.readTrace(sessionOf(context), number, test)

/** A test's past in this session. */
export const history = (test: string, context?: ToolContext): History => testing().reads.history(sessionOf(context), test)

/** Deletes a batch that ended, with what it kept. */
export const removeBatch = (number: number, context?: ToolContext): void => testing().runs.remove(sessionOf(context), number)

/**
 * Renshi: the choices of the setting `config`, the Playwright configs of the project's folder and of the folders its
 * sessions work in (a session's branch may have one the project folder lacks), the nearest to a root first.
 */
export function settingChoices(id: string, project?: string): SettingChoice[] {
  if (id !== 'config' || !project) return []
  const folders = sessions().flatMap((s) => (s.project === project && s.folder ? [s.folder] : []))
  return configsOf([project, ...folders]).map((value) => ({ value }))
}

/** Renshi: these commands were lost with a process that died; their batches end as stopped. */
export const onJobsLost = (ids: string[]) => testing().runs.jobsLost(ids)

/** Renshi: a session was deleted, its files and commands with it. */
export const onSessionDeleted = (id: string) => testing().forget(id)
