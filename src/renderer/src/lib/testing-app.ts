import { openTakenOverPage } from '../../../features/apps/renderer'
import { TESTING_APP, testingCannotStart, testingDown } from '../../../features/apps/shared'
import type { Project } from '../../../shared/core/projects'
import type { Settings } from '../../../shared/app-settings'

/**
 * The Testing app as the built-in tests' renderer side sees it (features/tests): core's, as the tests feature may not
 * import the apps' (they reach each other through the shared kinds).
 */

/** Why Testing cannot start in a project's sessions, where the old test tabs stand in for it; undefined elsewhere. */
export const testingDownIn = (apps: Settings['apps'], project: string, known: Pick<Project, 'path' | 'git'> | undefined): string | undefined =>
  testingDown(apps, project, known)

/** Testing is installed and cannot start, whatever the project. */
export const testingStandsAside = (apps: Settings['apps']): boolean => !!testingCannotStart(apps)

/** Opens one of Testing's pages in a session's workspace, or its "not installed" tab saying what `kept` is. */
export const openInTesting = (sessionId: string, path: string, kept: string): void => openTakenOverPage(sessionId, { app: TESTING_APP, appName: 'Testing', path, kept })
