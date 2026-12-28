import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { settingsLink } from '../../../shared/core/settings-links'
import { allSkills } from '../../../features/skills/shared'
import { appAlerts } from '../../../features/notifications/shared'
import { appSettingLines, appSkills } from '../../../features/apps/main'
import { viewProjects, type AppInstallation, type AppView } from '../../../features/apps/shared'
import { isNoProject } from '../../../shared/core/no-project'
import type { Settings } from '../../../shared/app-settings'
import { agentSettingsLines } from '../../../features/agents/main'
import { text } from '../registrar'
import { openInApps } from '../../../features/open-in/main'
import { getSettings, isPreferenceKey, PREFERENCES, showPreference, type PreferenceKey } from '../../settings'
import { NOTIFICATION_ACCESS, SETTINGS_ACCESS, type AgentAccess } from './access'
import type { SettingsToolsContext } from './context'
import { settingsToolRegistrar, settingsWriter } from './write'
import { chatgptSkills } from '../../sessions/skills'

/** Where the user-only settings are, for their links (Advanced otherwise). */
const USER_ONLY_PAGES: Partial<Record<keyof Settings, string>> = {
  userName: 'general',
  feedbackEmail: 'general',
  defaultPermissionMode: 'models',
  executables: 'agents',
  profiles: 'profiles',
  defaultProfile: 'profiles',
  apps: 'apps',
  appRepositories: 'apps',
  linksOpenIn: 'browser',
  tracing: 'tracing'
}

/** The sidebar's pages, in its order (src/renderer/src/settings/page-ids.ts). */
const PAGES: Array<{ id: string; label: string }> = [
  { id: 'general', label: 'General' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'models', label: 'Default models' },
  { id: 'git', label: 'Git' },
  { id: 'browser', label: 'Browser' },
  { id: 'agents', label: 'Agents' },
  { id: 'environment', label: 'Variables' },
  { id: 'profiles', label: 'Profiles' },
  { id: 'skills', label: 'Skills' },
  { id: 'tracing', label: 'Tracing' },
  { id: 'apps', label: 'Apps' },
  { id: 'advanced', label: 'Advanced' }
]

/**
 * Renshi's own settings, for every project: the simple ones (change_setting, driven by
 * src/main/settings/preferences.ts); the default models and how each agent signs in are the agents
 * feature's tools (registerAgentTools). Every change is a settings action the user approves, even in
 * full-access chats: it reaches every project.
 */
export function registerAppTools(server: McpServer, ctx: SettingsToolsContext) {
  const tool = settingsToolRegistrar(server)
  const write = settingsWriter(ctx)

  tool(
    'get_settings',
    "Read Renshi's app-wide settings, page by page as in Settings: each value, what it accepts, and its link (renshi://settings/…). Some are marked USER ONLY: you cannot change those; give the user the link. When the user wants to see or change an agent's API key, the Agents page gives the link to that exact screen (you never see the secret itself). The session's project has its own: get_project_settings. Skills: list_skills.",
    { page: z.string().optional().describe(`Only one page: ${PAGES.map((p) => p.id).join(', ')}`) },
    async ({ page }) => text(await settingsMarkdown(page, isNoProject(ctx.session.project) ? undefined : ctx.session.project))
  )

  const keys = Object.keys(PREFERENCES) as PreferenceKey[]
  tool(
    'change_setting',
    `Change one of Renshi's simple settings (they apply to every project). The user approves it first. Settings and their values:\n${keys
      .map((k) => `- ${k}: ${PREFERENCES[k].label}. ${PREFERENCES[k].values}`)
      .join('\n')}`,
    {
      setting: z.enum(keys as [PreferenceKey, ...PreferenceKey[]]),
      value: z.unknown().describe('The new value, as listed for the setting (an object setting takes only the fields to change)')
    },
    async ({ setting, value }) => {
      if (!isPreferenceKey(setting)) throw new Error(`Unknown setting "${setting}".`)
      // Some clients send "true" or a JSON object as a string.
      const parsed = typeof value === 'string' && /^(true|false|-?\d+(\.\d+)?|\{.*\}|\[.*\])$/s.test(value.trim()) ? JSON.parse(value) : value
      if (setting === 'openInApp' && typeof parsed === 'string' && parsed) {
        const apps = await openInApps()
        if (!apps.some((a) => a.id === parsed)) throw new Error(`"${parsed}" is not an installed app. Installed: ${apps.map((a) => `${a.id} (${a.name})`).join(', ')}.`)
      }
      const p = PREFERENCES[setting]
      const before = getSettings()[setting]
      const change = `${p.label}: ${showPreference(setting, parsed)}`
      await write({ tool: 'change_setting', scope: 'app', change, action: { type: 'preference', key: setting, value: parsed } })
      const link = p.page ? ` Settings: ${settingsLink({ kind: 'page', page: p.page, row: p.row })}` : ''
      return text(`${change}. It was: ${showPreference(setting, before)}.${link}`)
    }
  )

  tool(
    'set_app_notifications',
    "Turn an installed app's notifications on or off, in every project: listed on the Notifications screen, shown as a banner, played with a sound. Omit a switch to keep it. get_settings (page notifications) lists the apps and their switches. The user approves it first.",
    {
      app: z.string().describe('An installed app, by its name or its id (publisher/name), as get_settings lists them'),
      list: z.boolean().optional().describe('Listed on the Notifications screen'),
      banner: z.boolean().optional().describe("The computer's banner"),
      sound: z.boolean().optional().describe('The notification sound')
    },
    async ({ app, list, banner, sound }) => {
      const installed = installedApps(getSettings())
      const wanted = app.trim().toLowerCase()
      const found = installed.find((i) => i.app.toLowerCase() === wanted || i.name.toLowerCase() === wanted)
      if (!found) throw new Error(`No installed app "${app}". Installed: ${installed.map((i) => `${i.name} (${i.app})`).join(', ') || 'none'}.`)
      const patch = { ...(list !== undefined && { list }), ...(banner !== undefined && { banner }), ...(sound !== undefined && { sound }) }
      if (!Object.keys(patch).length) throw new Error('Give list, banner or sound.')
      const change = `Notifications of ${found.name} (every project): ${Object.entries(patch).map(([k, v]) => `${k} ${v ? 'on' : 'off'}`).join(', ')}`
      await write({ tool: 'set_app_notifications', scope: 'app', change, action: { type: 'notification.alerts', app: found.app, patch } })
      return text(`${change}. Settings: ${settingsLink({ kind: 'page', page: 'notifications', row: 'notify-apps' })}`)
    }
  )

  tool(
    'set_view_order',
    "Reorder the installed apps' views (their rows in the sidebar and their tabs in sessions), in every project: the views given come first, in that order, the others follow as they are. get_settings (page apps) lists them in their current order. The user approves it first.",
    { views: z.array(z.string()).min(1).describe('View ids, in the order wanted') },
    async ({ views }) => {
      const all = orderedViews(getSettings())
      const unknown = views.filter((id) => !all.some((v) => v.view.id === id))
      if (unknown.length) throw new Error(`No view ${unknown.map((id) => `"${id}"`).join(', ')}. Views: ${all.map(viewLine).join('; ') || 'none'}.`)
      const ids = [...new Set(views)]
      const names = ids.map((id) => all.find((v) => v.view.id === id)!.view.name)
      const change = `Order the app views: ${names.join(', ')}${ids.length < all.length ? ' (the others follow)' : ''}`
      await write({ tool: 'set_view_order', scope: 'app', change, action: { type: 'app.view.order', views: ids } })
      return text(`${change}. Settings: ${settingsLink({ kind: 'page', page: 'apps' })}`)
    }
  )
}

/** Every view, in the order of the sidebar and the session tabs (`viewOrder`, the others after by installation; the renderer's `allViews`). */
function orderedViews(settings: Settings): Array<{ installation: AppInstallation; view: AppView }> {
  const views = settings.apps.flatMap((installation) => installation.views.map((view) => ({ installation, view })))
  const order = settings.viewOrder ?? []
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length)
  return views.map((v, i) => ({ v, i })).sort((a, b) => rank(a.v.view.id) - rank(b.v.view.id) || a.i - b.i).map(({ v }) => v)
}

const viewLine = ({ installation, view }: { installation: AppInstallation; view: AppView }) =>
  `${view.name} (id ${view.id}, app ${installation.name}, ${view.place === 'sidebar' ? 'sidebar' : viewProjects(view) ? `sessions of ${viewProjects(view)!.join(', ')}` : 'every session'})`

/** The installed apps, one per app id (several installations of an app share its notifications' switches). */
function installedApps(settings: Settings): AppInstallation[] {
  const seen = new Set<string>()
  return settings.apps.filter((i) => !seen.has(i.app) && !!seen.add(i.app))
}

/**
 * A user-only setting's value for get_settings: profiles by name and id (their instructions are long), the rest as JSON.
 * Not which identity links open on: one the project does not have is invisible to its agent.
 */
function userOnlyValue(settings: Settings, key: keyof Settings): string {
  if (key === 'linksOpenIn') return { main: 'the main browser', private: "Renshi's browser, Private", identity: "Renshi's browser, on an identity" }[settings.linksOpenIn.kind]
  if (key !== 'profiles') return JSON.stringify(settings[key])
  return settings.profiles.map((p) => `${p.name} (id ${p.id})`).join('; ') || '(none)'
}

/** get_settings: every app-wide setting, grouped like the Settings sidebar. */
async function settingsMarkdown(only?: string, project?: string): Promise<string> {
  const settings = getSettings()
  const sections = new Map<string, string[]>(PAGES.map((p) => [p.id, []]))
  const add = (page: string, line: string) => sections.get(page)?.push(line)

  for (const key of Object.keys(PREFERENCES) as PreferenceKey[]) {
    const p = PREFERENCES[key]
    let value = showPreference(key, settings[key])
    if (key === 'openInApp') value += `; installed: ${(await openInApps()).map((a) => `${a.id} (${a.name})`).join(', ')}`
    add(p.page ?? 'general', `- ${key} = ${value} (${p.label}; accepts ${p.values})${p.page ? ` ${settingsLink({ kind: 'page', page: p.page, row: p.row })}` : ''}`)
  }

  const agents = agentSettingsLines(settings)
  agents.models.forEach((line) => add('models', line))
  agents.agents.forEach((line) => add('agents', line))

  add('environment', `Variables for every project: see get_project_settings (scope global); declare_variable with scope "global" adds one. ${settingsLink({ kind: 'page', page: 'environment', row: 'env' })}`)
  const skills = allSkills({ ...settings, appSkills: appSkills(), chatgptSkills: chatgptSkills() })
  add('skills', `${skills.length} skills (${skills.filter((s) => (settings.disabledSkills ?? []).includes(s.id)).length} off): list_skills. ${settingsLink({ kind: 'page', page: 'skills', row: 'skills' })}`)

  const onOff = (on: boolean) => (on ? 'on' : 'off')
  const apps = installedApps(settings)
  add('notifications', `- App notifications (set_app_notifications): ${apps.length ? '' : 'no app installed. '}${settingsLink({ kind: 'page', page: 'notifications', row: 'notify-apps' })}`)
  for (const i of apps) {
    const a = appAlerts(settings.notifications, i.app)
    add('notifications', `  - ${i.name} (${i.app}): list ${onOff(a.list)}, banner ${onOff(a.banner)}, sound ${onOff(a.sound)}`)
  }
  add('notifications', `- Saved views: ${settings.notifications.views.map((v) => v.name).join(', ') || '(none)'}: USER ONLY, ${NOTIFICATION_ACCESS.views.userOnly} ${settingsLink({ kind: 'page', page: 'notifications' })}`)

  const views = orderedViews(settings)
  add('apps', `- Views of the installed apps, in order (set_view_order): ${views.length ? '' : '(none)'}`)
  views.forEach((v, i) => add('apps', `  ${i + 1}. ${viewLine(v)}`))

  const fields = appSettingLines(settings.apps, project)
  if (fields.length) add('apps', '- Settings of the installed apps (set_app_setting):')
  fields.forEach((line) => add('apps', `  ${line}`))

  add('advanced', `- Reset all settings: USER ONLY. ${settingsLink({ kind: 'page', page: 'advanced', row: 'reset' })}`)
  // Straight from access.ts, so a setting marked user-only shows here without more code.
  for (const [key, access] of Object.entries(SETTINGS_ACCESS) as Array<[keyof Settings, AgentAccess]>) {
    if (typeof access !== 'object' || !('userOnly' in access)) continue
    const page = USER_ONLY_PAGES[key] ?? 'advanced'
    add(page, `- ${key} = ${userOnlyValue(settings, key)}: USER ONLY, ${access.userOnly} ${settingsLink({ kind: 'page', page })}`)
  }

  const pages = PAGES.filter((p) => !only || p.id === only)
  if (!pages.length) throw new Error(`No page "${only}". Pages: ${PAGES.map((p) => p.id).join(', ')}.`)
  const lines = ['# Renshi settings (every project)', 'Simple settings change with change_setting(setting, value); the others name their tool. USER ONLY ones: give the link.']
  for (const page of pages) lines.push('', `## ${page.label}`, ...(sections.get(page.id) ?? []))
  return lines.join('\n')
}
