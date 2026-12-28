import type { Project, ProjectSettings } from '../../../shared/core/projects'
import { connectorOf, savedConnectors } from './apps'
import { appInProject } from './places'
import type { AppSettingValues } from './setting-values'
import type { AppInstallation } from './types'

/**
 * Testing (`vqa/testing`), the included app that took over Renshi's built-in Playwright feature (`src/features/tests`;
 * plan `docs/architecture/app-powers-plan.md`, step 10). Until that feature goes (step 11), its Test Cases and Test
 * Results tabs, its tools on the `qa` server and its briefing come back only where Testing is installed and cannot start:
 * never both sets of test tools in one chat, and nothing where Testing is not installed.
 */
export const TESTING_APP = 'vqa/testing'
/** Testing's own server: its tools are the agents' test tools. */
export const TESTING_SERVER = 'tests'
/**
 * Where Testing may be, as its manifest says (`places`): `testing.test.ts` holds it to it. Any project, a Git repository
 * or not: in a folder that is none, its set-up skill starts one (`skills/set-up/SKILL.md`, step 3).
 */
export const TESTING_RULES = { places: ['sessions' as const], repository: false }
/** Its one setting: the Playwright config, per project. */
export const TESTING_CONFIG = 'config'

type Apps = readonly AppInstallation[]

export const testingInstallation = (apps: Apps): AppInstallation | undefined => apps.find((a) => a.app === TESTING_APP)

/**
 * Why Testing cannot start for a project's sessions (its build or program failed when its tools were last listed), when
 * it is there and cannot; undefined otherwise. While it says something the built-in tests serve those sessions.
 * `known`: the project, when it is one.
 */
export function testingDown(apps: Apps, project: string, known: Pick<Project, 'path' | 'git'> | undefined): string | undefined {
  const installation = testingInstallation(apps)
  if (!installation || !appInProject(installation, project, TESTING_RULES, known)) return undefined
  return startError(installation)
}

/** Why Testing, installed, cannot start anywhere, whatever the project. */
export const testingCannotStart = (apps: Apps): string | undefined => {
  const installation = testingInstallation(apps)
  return installation && startError(installation)
}

function startError(installation: AppInstallation): string | undefined {
  const state = connectorOf({ connectors: savedConnectors(installation) }, TESTING_SERVER)
  return state && !state.off && state.error ? state.error : undefined
}

/** The config chosen for Testing in a project, which the built-in tests use too while they stand in for it. */
export function testingConfig(apps: Apps, project: string): string | undefined {
  const value = testingInstallation(apps)?.settings?.projects?.[project]?.[TESTING_CONFIG]
  return typeof value === 'string' && value ? value : undefined
}

/**
 * What an included app starts with when it is installed, where it took over a setting of Renshi's: Testing, the
 * Playwright config each project chose in Project settings (`ProjectSettings.testConfig`). From then on it is the app's.
 */
export function startingSettings(appId: string, projects: Readonly<Record<string, Pick<ProjectSettings, 'testConfig'>>>): AppSettingValues | undefined {
  if (appId !== TESTING_APP) return undefined
  const chosen = Object.entries(projects).flatMap(([path, p]) => (p.testConfig?.trim() ? [[path, { [TESTING_CONFIG]: p.testConfig.trim() }] as const] : []))
  return chosen.length ? { projects: Object.fromEntries(chosen) } : undefined
}
