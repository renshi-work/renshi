import { DEFAULT_SETTINGS } from '../../shared/settings'
import { projectEnvironments } from '../../shared/core/environments'
import { normalizeAgents, normalizeConnections, normalizeLoadout } from '../../features/agents/shared'
import { freeVariableName } from '../../shared/core/http-sign-in'
import { FIRST_STARTER_IDS, GENERAL_PROFILE_ID, STARTER_PROFILES, normalizeProfiles, withLegacyTools } from '../../shared/profiles'
import { withSlugs, type AppView } from '../../features/apps/shared'
import type { EnvVar, ProjectEnvironment, ProjectSettings } from '../../shared/core/projects'
import type { Settings } from '../../shared/app-settings'
import { renameLegacyText } from '../../shared/core/legacy-names'
import { migrateProjectIdentities, storedLinksOpenIn, type IdentityLastUse } from '../../features/browsers/shared'
import { normalizeTracing } from '../../features/tracing/shared'

/**
 * settings.json as read: the stored object brought to today's `Settings`. Every migration of an older file runs here,
 * on every load (not once), so each one must leave an already migrated file as it is (load.test.ts checks that).
 * Plain code, no Electron: store.ts does the file, and gives `lastUse` (when each project last browsed on an identity,
 * read from its history only when a migration needs it).
 */
export function settingsFromFile(file: Record<string, unknown>, lastUse: IdentityLastUse = () => ({})): Settings {
  // Settings → Browser → Downloads → "Also copy to" is gone.
  const { downloads: _downloads, ...stored } = file as Partial<Settings> & { downloads?: unknown }
  const agents = normalizeAgents(stored.agents)
  // A project's identities had their own description and the agent's access (Allow / Ask / Never): now given or not.
  const identities = migrateProjectIdentities(
    Array.isArray(stored.browserIdentities) ? stored.browserIdentities : [],
    migrateAppVariableNames(migrateSignIns(migrateProjects(stored.projects ?? {}), stored.env)),
    lastUse
  )
  return {
    ...DEFAULT_SETTINGS,
    ...storedSounds(stored),
    // Fields Renshi no longer reads (the Inbox's and the integrations', which older versions still use) stay as they are.
    ...stored,
    ...sidebarViews({ ...stored, apps: withSlugs(stored.apps ?? []) }),
    agents,
    loadout: normalizeLoadout(stored.loadout, agents, stored.defaultProvider ?? DEFAULT_SETTINGS.defaultProvider),
    connections: normalizeConnections(stored.connections),
    notifications: storedNotifications(stored.notifications),
    tracing: normalizeTracing(stored.tracing),
    browserIdentities: identities.browserIdentities,
    linksOpenIn: storedLinksOpenIn(stored.linksOpenIn, identities.browserIdentities),
    profiles: storedProfiles(stored),
    starterProfiles: STARTER_PROFILES.map((p) => p.id),
    defaultPermissionMode: storedPermissionMode(stored),
    autoPermissionDefault: true,
    defaultProfile: typeof stored.defaultProfile === 'string' && stored.defaultProfile ? stored.defaultProfile : DEFAULT_SETTINGS.defaultProfile,
    projects: identities.projects,
    ...migrateSkillProjects(stored)
  }
}

/**
 * A user skill's projects were its own `projects` (empty: every project); every skill's are now in `skillProjects`.
 * A list moves there as Selected projects, and the field goes, so a migrated file stays as it is.
 */
function migrateSkillProjects(stored: Partial<Settings>): Pick<Settings, 'skills' | 'skillProjects'> {
  const skillProjects = { ...(stored.skillProjects ?? {}) }
  const skills = (stored.skills ?? DEFAULT_SETTINGS.skills).map((skill) => {
    const { projects, ...s } = skill as typeof skill & { projects?: unknown }
    if (Array.isArray(projects) && projects.length && !skillProjects[s.id]) {
      skillProjects[s.id] = { all: false, projects: [...new Set(projects.filter((p): p is string => typeof p === 'string' && !!p))] }
    }
    return { ...s, description: renameLegacyText(s.description), body: renameLegacyToolNames(renameLegacyText(s.body)) }
  })
  return { skills, skillProjects }
}

const OLD_GENERAL_DESCRIPTION = 'A coding assistant for the project, without the browser or test reporting.'
const GENERAL_DESCRIPTION = STARTER_PROFILES.find((p) => p.id === GENERAL_PROFILE_ID)?.description

/**
 * The user's profiles. A settings file without them (a new install, or saved before profiles) starts with the starter
 * profiles, and so does one from when QA and General were built in and not stored (none saved, the default one of
 * them: deleting the default profile now sets it to "No profile"; the user's own saved then come after the starters).
 * After that, deleting every profile leaves none.
 * A starter profile added since the file was saved (not in `starterProfiles`) is added once, after the user's own.
 */
function storedProfiles(stored: Partial<Settings>) {
  // Each with the `tools` older versions still read (all on).
  return profilesFromFile(stored).map(withLegacyTools)
}

function profilesFromFile(stored: Partial<Settings>) {
  if (!Array.isArray(stored.profiles)) return structuredClone(STARTER_PROFILES)
  // Instructions written before the rename may name the app's variables or skills by the old name.
  const profiles = normalizeProfiles(stored.profiles).map((p) => ({
    ...p,
    instructions: renameLegacyText(p.instructions),
    // General's shipped description said what it lacked; every profile has all the tools now.
    ...(p.description === OLD_GENERAL_DESCRIPTION && { description: GENERAL_DESCRIPTION })
  }))
  // Built-in era: only the user's own were stored, and the default could be a built-in one, absent from the list
  // (since then, deleting the default profile sets "No profile", so a stored default is always in the list).
  const builtinEra =
    !stored.starterProfiles &&
    FIRST_STARTER_IDS.includes(stored.defaultProfile ?? '') &&
    !profiles.some((p) => p.id === stored.defaultProfile)
  if (builtinEra) return [...structuredClone(STARTER_PROFILES), ...profiles.filter((own) => !STARTER_PROFILES.some((p) => p.id === own.id))]
  const offered = new Set(stored.starterProfiles ?? FIRST_STARTER_IDS)
  const added = STARTER_PROFILES.filter((p) => !offered.has(p.id) && !profiles.some((own) => own.id === p.id))
  return [...profiles, ...structuredClone(added)]
}

/**
 * Auto became the default for new chats: a file saved before then (no `autoPermissionDefault`) has its "Ask first",
 * the old default, moved to Auto once. Saved after, "Ask first" was chosen and stays. Chats keep their own mode.
 */
function storedPermissionMode(stored: Partial<Settings>): Settings['defaultPermissionMode'] {
  const mode = stored.defaultPermissionMode ?? DEFAULT_SETTINGS.defaultPermissionMode
  return !stored.autoPermissionDefault && mode === 'ask' ? 'auto' : mode
}

/** Apps' views placed in the Inbox vQA had move to the sidebar, after the ones already there. */
function sidebarViews({ apps = [], viewOrder = [] }: Partial<Settings>): Pick<Settings, 'apps' | 'viewOrder'> {
  const inInbox = (view: AppView) => (view.place as string) === 'inbox'
  const views = apps.flatMap((a) => a.views)
  const moved = new Set(views.filter(inInbox).map((v) => v.id))
  if (!moved.size) return { apps, viewOrder }
  const order = [...new Set([...viewOrder, ...views.map((v) => v.id)])]
  return {
    apps: apps.map((a) => ({ ...a, views: a.views.map((v) => (inInbox(v) ? { ...v, place: 'sidebar' } : v)) })),
    viewOrder: [...order.filter((id) => !moved.has(id)), ...order.filter((id) => moved.has(id))]
  }
}

/** The first versions saved a yes or no under this name (notifyOnFinish and notifyOnApproval replaced it). */
function storedNotifications(stored: Partial<Settings['notifications']> | boolean | undefined): Settings['notifications'] {
  const saved = typeof stored === 'object' ? stored : undefined
  return { apps: saved?.apps ?? {}, views: saved?.views ?? [] }
}

/** Saved when only a session that finished made a sound, its choice being "none" or the sound (`completionSound`, left in the file for older versions). */
function storedSounds(stored: Partial<Settings> & { completionSound?: 'none' | Settings['notificationSound'] }): Partial<Settings> {
  const sound = stored.completionSound
  return sound && sound !== 'none' ? { soundOnFinish: true, notificationSound: sound } : {}
}

/** Skills saved (or duplicated from a built-in) when set_project_instructions was called set_testing_notes. */
const renameLegacyToolNames = (body: string) => body.replace(/\bset_testing_notes\b/g, 'set_project_instructions')

/** Projects saved before environments existed: their App URL and base branch become a "Default" environment. */
function migrateProjects(projects: Record<string, ProjectSettings>): Record<string, ProjectSettings> {
  const migrated: Record<string, ProjectSettings> = {}
  for (const [path, project] of Object.entries(projects)) {
    if (project.environments?.length || (!project.startUrl && !project.baseBranch)) {
      migrated[path] = project
      continue
    }
    const { startUrl: _url, baseBranch: _branch, ...rest } = project
    migrated[path] = { ...rest, environments: projectEnvironments(project) }
  }
  return migrated
}

/** How a sign-in's credential was saved before credentials had to be variables. */
type LegacyCredential = string | { variable: string } | { value: string }

/**
 * Setup scripts, run commands and project instructions saved when the app's variables, and its skills' commands, had an
 * earlier name (`OC_*`, then the one before Renshi: `renameLegacyText`).
 */
function migrateAppVariableNames(projects: Record<string, ProjectSettings>): Record<string, ProjectSettings> {
  return Object.fromEntries(
    Object.entries(projects).map(([path, p]) => [
      path,
      { ...p, setupScript: renameLegacyText(p.setupScript), runScript: renameLegacyText(p.runScript), instructions: renameLegacyText(p.instructions) }
    ])
  )
}

/**
 * Sign-ins saved while a credential could be a typed value: a variable keeps its name, a typed
 * value becomes a variable of the environment (HTTP_USERNAME, HTTP_PASSWORD) holding it.
 */
function migrateSignIns(projects: Record<string, ProjectSettings>, global: EnvVar[] | undefined): Record<string, ProjectSettings> {
  const migrated: Record<string, ProjectSettings> = {}
  for (const [path, project] of Object.entries(projects)) {
    const legacy = project.environments?.some((e) =>
      e.httpSignIns?.some((s) => typeof (s.username as LegacyCredential) !== 'string' || typeof (s.password as LegacyCredential) !== 'string')
    )
    if (!legacy || !project.environments) {
      migrated[path] = project
      continue
    }
    const environments = project.environments.map((environment): ProjectEnvironment => {
      const env = [...(environment.env ?? [])]
      const taken = () => [...(global ?? []), ...(project.env ?? []), ...env].map((v) => v.key)
      const toVariable = (credential: LegacyCredential, field: 'username' | 'password', address: string): string => {
        if (typeof credential === 'string') return credential
        if ('variable' in credential) return credential.variable
        const key = freeVariableName(field === 'username' ? 'HTTP_USERNAME' : 'HTTP_PASSWORD', taken())
        env.push({ key, value: credential.value, description: `HTTP sign-in ${field} for ${address}`, ...(field === 'username' && { secret: false }) })
        return key
      }
      const httpSignIns = environment.httpSignIns?.map((s) => ({
        ...s,
        username: toVariable(s.username as LegacyCredential, 'username', s.address),
        password: toVariable(s.password as LegacyCredential, 'password', s.address)
      }))
      return { ...environment, env, httpSignIns }
    })
    migrated[path] = { ...project, environments }
  }
  return migrated
}
