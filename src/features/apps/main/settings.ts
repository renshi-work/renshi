import type { ProviderId } from '../../../shared/core/agents'
import type { NotificationAlerts } from '../../notifications/shared'
import {
  type AppConnectorState,
  type AppHolder,
  type AppInstallation,
  type AppManifest,
  type AppPreviewState,
  type AppRepository,
  type AppAction,
  type AppsSettingsPart as Settings,
  type AppView,
  cleanView,
  type ConnectorAccess,
  type ConnectorUse,
  connectorOf,
  connectorsToSave,
  holderById,
  isPreviewHolder,
  previewInstallation,
  previewSource,
  projectProblem,
  SERVER_NAME,
  settingProblem,
  viewProblem,
  viewProjects,
  withSetting
} from '../shared'
import { isNoProject, NO_PROJECT } from '../../../shared/core/no-project'
import type { Project } from '../../../shared/core/projects'
import { knownProject } from './host'
import { holderManifest } from './keys/holders'

/** The apps' settings rules (the `app.*` actions, dispatched by core's `applySettingsAction`): installations and views. Files are the rest of main's to manage. */

/** What the rules ask outside the settings: what an app declares (by holder id), and Renshi's projects. */
export interface AppFacts {
  manifest(holderId: string): AppManifest | undefined
  project(path: string): Project | undefined
}
const FACTS: AppFacts = { manifest: holderManifest, project: knownProject }

/** Applies one `app.*` action to the settings: the part that changes. */
export function appSettingsPatch(settings: Settings, action: AppAction, facts: AppFacts = FACTS): Partial<Settings> {
  switch (action.type) {
    case 'app.save':
      return saveApp(settings, action.installation)
    case 'app.rename':
      return renameApp(settings, action.installation, action.name)
    case 'app.remove':
      return removeApp(settings, action.id)
    case 'app.view.save':
      return saveAppView(settings, action.installation, action.view, facts)
    case 'app.view.remove':
      return removeAppView(settings, action.installation, action.view)
    case 'app.view.order':
      return orderAppViews(settings, action.views)
    case 'app.setting':
      return saveAppSetting(settings, action, facts)
    case 'app.preinstalled':
      return { preinstalledApps: [...new Set([...(settings.preinstalledApps ?? []), ...action.apps])] }
    case 'app.views.pin':
      return pinViews(settings, action.projects, facts)
    case 'app.connector.access':
      return connectorAccess(settings, action.installation, action.server, action.access)
    case 'app.connector.agent':
      return connectorAgent(settings, action.installation, action.server, action.provider, action.use)
    case 'app.connector.off':
      return connectorOff(settings, action.installation, action.server, action.off)
    case 'app.connector.seen':
      return connectorSeen(settings, action.installation, action.server)
    case 'app.preview.save':
      return savePreview(settings, action.id, action.preview)
    case 'app.preview.alerts':
      return previewAlerts(settings, action.id, action.kind, action.patch)
    case 'app.move':
      return moveApp(settings, action.from, action.to)
    case 'app.repository.save':
      return saveRepository(settings, action.repository)
    case 'app.repository.remove':
      return removeRepository(settings, action.id)
  }
}

export function saveApp(settings: Settings, installation: AppInstallation): Partial<Settings> {
  if (!installation.name.trim()) throw new Error('Give the installation a name.')
  if (!/^[\w.-]+\/[\w.-]+$/.test(installation.app)) throw new Error(`Not an app id: "${installation.app}".`)
  const clean: AppInstallation = {
    ...installation,
    name: installation.name.trim(),
    views: installation.views.map((v) => ({ ...v, name: v.name.trim() || installation.name.trim(), path: v.path.startsWith('/') ? v.path : `/${v.path}` }))
  }
  const exists = settings.apps.some((a) => a.id === clean.id)
  return { apps: exists ? settings.apps.map((a) => (a.id === clean.id ? clean : a)) : [...settings.apps, clean] }
}

/** A new name, nothing else: a rename never carries keys, nor what a stale copy of the installation said about them. */
export function renameApp(settings: Settings, id: string, name: string): Partial<Settings> {
  const found = settings.apps.find((a) => a.id === id)
  if (!found) throw new Error('This app is not installed any more.')
  return saveApp(settings, { ...found, name })
}

export function removeApp(settings: Settings, id: string): Partial<Settings> {
  return { apps: settings.apps.filter((a) => a.id !== id) }
}

export function removeAppView(settings: Settings, installation: string, view: string): Partial<Settings> {
  return { apps: settings.apps.map((a) => (a.id === installation ? { ...a, views: a.views.filter((v) => v.id !== view) } : a)) }
}

export function moveApp(settings: Settings, from: string, to: string): Partial<Settings> {
  const { apps, views } = settings.notifications
  const { [from]: alerts, ...others } = apps
  const renamed = (id: string) => (id === from ? to : id)
  return {
    apps: settings.apps.map((a) => (a.app === from ? { ...a, app: to, updatedAt: Date.now() } : a)),
    notifications: {
      apps: alerts ? { ...others, [to]: alerts } : apps,
      views: views.map((v) => ({
        ...v,
        filter: { ...v.filter, apps: v.filter.apps.map(renamed), kinds: v.filter.kinds.map((k) => k.replace(`${from}#`, `${to}#`)) }
      }))
    }
  }
}

export function saveRepository(settings: Settings, repository: AppRepository): Partial<Settings> {
  return { appRepositories: [...settings.appRepositories.filter((r) => r.id !== repository.id), repository] }
}

export const removeRepository = (settings: Settings, id: string): Partial<Settings> => ({ appRepositories: settings.appRepositories.filter((r) => r.id !== id) })

/** Keeps the ids of views that exist, once each. */
export function orderAppViews(settings: Settings, views: string[]): Partial<Settings> {
  const known = new Set(settings.apps.flatMap((a) => a.views.map((v) => v.id)))
  return { viewOrder: [...new Set(views)].filter((id) => known.has(id)) }
}

/**
 * Adds or replaces a view, held to what its app allows (`viewProblem`: its places, a Git repository). An app whose files
 * cannot be read any more allows any place: its views can still be renamed.
 */
export function saveAppView(settings: Settings, installation: string, asked: AppView, facts: AppFacts): Partial<Settings> {
  const found = settings.apps.find((a) => a.id === installation)
  if (!found) throw new Error('This app is not installed any more.')
  const before = found.views.find((v) => v.id === asked.id)
  const problem = viewProblem(asked, before, facts.manifest(installation), facts.project)
  if (problem) throw new Error(problem)
  const view = cleanView(asked)
  return saveApp(settings, { ...found, views: before ? found.views.map((v) => (v.id === view.id ? view : v)) : [...found.views, view] })
}

/**
 * A project was added: each sessions view in "All projects" keeps to the projects there before (`projects`, No project
 * too) that its app can be in, so the new one starts without it. Nothing changes when there were none: a first project
 * gets what was installed before it.
 */
export function pinViews(settings: Settings, projects: string[], facts: AppFacts): Partial<Settings> {
  if (!projects.some((p) => !isNoProject(p))) return {}
  let changed = false
  const apps = settings.apps.map((app) => {
    const manifest = facts.manifest(app.id)
    const allowed = [...new Set([...projects, NO_PROJECT])].filter((p) => !projectProblem(manifest, isNoProject(p) ? undefined : facts.project(p)))
    if (!allowed.length) return app
    const views = app.views.map((view) => {
      if (view.place !== 'sessions' || viewProjects(view)) return view
      changed = true
      return { ...view, projects: allowed }
    })
    return { ...app, views }
  })
  return changed ? { apps } : {}
}

/** One of the settings Renshi draws for an app: an installation's, or a preview's own (started from the installation's it runs as). */
export function saveAppSetting(settings: Settings, { installation: id, id: field, project, value }: Extract<AppAction, { type: 'app.setting' }>, facts: AppFacts): Partial<Settings> {
  const problem = settingProblem(facts.manifest(id), field, project, value)
  if (problem) throw new Error(problem)
  if (project !== undefined && !facts.project(project)) throw new Error(`Not one of your projects: ${project}.`)
  const source = previewSource(id)
  if (source) {
    const preview = settings.appPreviews?.[id] ?? { sessionId: source.sessionId, artifactId: source.artifactId }
    return savePreview(settings, id, { ...preview, settings: withSetting(preview.settings ?? previewInstallation(settings, source)?.settings, field, project, value) })
  }
  const found = settings.apps.find((a) => a.id === id)
  if (!found) throw new Error('This app is not installed any more.')
  return saveApp(settings, { ...found, settings: withSetting(found.settings, field, project, value) })
}

/** A preview's own keys and servers' state (`id` = its holder id); null forgets it (its first Install moved them). */
export function savePreview(settings: Settings, id: string, preview: AppPreviewState | null): Partial<Settings> {
  const source = previewSource(id)
  if (!source) throw new Error(`Not a preview: "${id}".`)
  const rest = Object.fromEntries(Object.entries(settings.appPreviews ?? {}).filter(([key]) => key !== id))
  if (!preview) return { appPreviews: rest }
  return { appPreviews: { ...rest, [id]: { ...preview, sessionId: source.sessionId, artifactId: source.artifactId } } }
}

/** A preview's Alerts tab: the same rules as Settings → Notifications (`notification.alerts`), on the preview's own set. */
export function previewAlerts(settings: Settings, id: string, kind: string | undefined, patch: Partial<NotificationAlerts>): Partial<Settings> {
  const source = previewSource(id)
  if (!source) throw new Error(`Not a preview: "${id}".`)
  const preview = settings.appPreviews?.[id] ?? { sessionId: source.sessionId, artifactId: source.artifactId }
  const before = preview.alerts ?? {}
  const alerts = kind ? { ...before, kinds: { ...before.kinds, [kind]: { ...before.kinds?.[kind], ...patch } } } : { ...before, ...patch }
  return savePreview(settings, id, { ...preview, alerts })
}

/** One of an app's servers changed, in an installation or (a preview holder id) a preview. */
function withConnector(settings: Settings, id: string, server: string, change: (connector: AppConnectorState) => AppConnectorState): Partial<Settings> {
  if (!SERVER_NAME.test(server)) throw new Error(`Not a server's name: "${server}".`)
  const changed = (found: AppHolder | undefined) => connectorsToSave({ ...found?.connectors, [server]: change(connectorOf(found, server) ?? {}) })
  const found = holderById(settings, id)
  if (isPreviewHolder(id)) {
    const source = previewSource(id)!
    const preview = settings.appPreviews?.[id] ?? { sessionId: source.sessionId, artifactId: source.artifactId }
    return savePreview(settings, id, { ...preview, ...changed(found) })
  }
  if (!found?.installation) throw new Error('This app is not installed any more.')
  return saveApp(settings, { ...found.installation, ...changed(found) })
}

const ACCESS: ConnectorAccess[] = ['allow', 'ask', 'off']

/** What the agent may do with some of a server's tools: only tools it listed, only the three choices. */
export function connectorAccess(settings: Settings, id: string, server: string, access: Record<string, ConnectorAccess>): Partial<Settings> {
  return withConnector(settings, id, server, (connector) => {
    const known = new Set((connector.tools ?? []).map((t) => t.name))
    const picked = Object.entries(access).filter(([name, value]) => known.has(name) && ACCESS.includes(value))
    return { ...connector, access: { ...connector.access, ...Object.fromEntries(picked) } }
  })
}

/** Which server an agent uses for the service: its own, or the app's. */
export function connectorAgent(settings: Settings, id: string, server: string, provider: ProviderId, use: ConnectorUse): Partial<Settings> {
  if (use !== 'own' && use !== 'ours') throw new Error(`Not a choice: "${use}".`)
  return withConnector(settings, id, server, (connector) => ({ ...connector, agents: { ...connector.agents, [provider]: use } }))
}

/** A server given to the agents or not. */
export const connectorOff = (settings: Settings, id: string, server: string, off: boolean): Partial<Settings> =>
  withConnector(settings, id, server, ({ off: _, ...connector }) => (off ? { ...connector, off: true } : connector))

export const connectorSeen = (settings: Settings, id: string, server: string): Partial<Settings> =>
  withConnector(settings, id, server, (connector) => ({ ...connector, seenAt: Date.now() }))
