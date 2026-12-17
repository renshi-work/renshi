import { TESTING_APP, testingCannotStart, testingConfig, testingDown, type AppSource } from '../shared'
import { getSettings, knownProject } from './host'
import { installation } from './keys/holders'

/**
 * Why Testing cannot start for a project's sessions, when it is installed there and cannot (`testingDown`): the built-in
 * tests (tabs, `qa` tools, briefing) then serve them, and Testing's server is not given to their chats.
 */
export function builtInTestsReason(project: string): string | undefined {
  const { apps } = getSettings()
  // The project is looked for only when Testing is down somewhere: most of the time it is not.
  return testingCannotStart(apps) && testingDown(apps, project, knownProject(project))
}

/** The Playwright config chosen for Testing in a project: the built-in tests use it while they stand in for it. */
export const testingConfigOf = (project: string): string | undefined => testingConfig(getSettings().apps, project)

/**
 * `tests_run` as the built-in Test Results sent it, now for a batch the person starts in Testing's pages (server.ts's
 * `run`): how many tests it names, 0 for all. An agent's runs were never counted. Counts only.
 */
export function testsRunEvent(source: AppSource, name: string, args: unknown[]): { cases: number } | undefined {
  if (name !== 'run' || source.kind !== 'installation' || installation(source.installationId)?.app !== TESTING_APP) return undefined
  const tests = (args[0] as { tests?: unknown } | undefined)?.tests
  return { cases: Array.isArray(tests) ? tests.length : 0 }
}
