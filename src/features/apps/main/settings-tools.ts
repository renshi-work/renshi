import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { settingsLink } from '../../../shared/core/settings-links'
import { toolRegistrar, text } from '../../../main/tools/registrar'
import { appFields, settingValue, type AppAction, type AppInstallation, type AppSettingDef, type AppSettingValue } from '../shared'
import { settingChoices } from './apps'
import { holderManifest, installationLabel, installationNamed } from './keys/holders'

/** The agent's tool for the settings an app declares and Renshi draws (manifest `settings` as a list), on the `settings` server. */
export const APP_SETTING_TOOLS = ['set_app_setting'] as const

/** One change the tool asks for: core's `settingsWriter` checks it, asks the user, then applies the action. */
export interface AppSettingChange {
  tool: (typeof APP_SETTING_TOOLS)[number]
  /** `project`: this session's project only. `app`: every project, always asked. */
  scope: 'app' | 'project'
  /** One plain line: what changes, shown in the approval. */
  change: string
  action: AppAction
}

export interface AppSettingToolsHost {
  /** The session's project; undefined in No project. */
  project: string | undefined
  write(change: AppSettingChange): Promise<unknown>
}

/** Its own settings, then Renshi's for it (`renshi.writingAgent` for an app with `write`). */
const fieldsOf = (found: AppInstallation): AppSettingDef[] => appFields(holderManifest(found.id))
const shown = (value: AppSettingValue | undefined) => (value === undefined ? '(not set)' : typeof value === 'boolean' ? (value ? 'on' : 'off') : value)

function accepts(field: AppSettingDef): string {
  if (field.type === 'switch') return 'true or false'
  if (field.type === 'text') return 'a text'
  return Array.isArray(field.choices) ? `one of ${field.choices.map((c) => c.value).join(', ')}` : 'one of the choices its app lists (a wrong value answers them)'
}

/** Each installed app's settings with their values, for get_settings. `project`: the session's, whose own values are shown. */
export function appSettingLines(apps: AppInstallation[], project: string | undefined): string[] {
  return apps.flatMap((found) =>
    fieldsOf(found).map((field) => {
      const per = field.per === 'project' ? (project ? 'this project' : 'per project: this session has none') : 'every project'
      const link = settingsLink({ kind: 'page', page: `app:${found.id}`, row: `setting:${field.id}` })
      return `- ${installationLabel(found)}, ${field.id} = ${shown(settingValue(field, found.settings, project))} (${field.label}; ${per}; accepts ${accepts(field)}) ${link}`
    })
  )
}

/** What the agent sent, as the field takes it: some clients send "true"; an empty text unsets. */
function given(field: AppSettingDef, value: unknown): AppSettingValue | null {
  if (value === null || value === undefined || value === '') return null
  if (field.type === 'switch') {
    if (value === true || value === 'true') return true
    if (value === false || value === 'false') return false
    throw new Error(`"${field.label}" takes true or false.`)
  }
  return typeof value === 'string' ? value : String(value)
}

export function registerAppSettingTools(server: McpServer, host: AppSettingToolsHost) {
  toolRegistrar(server)(
    'set_app_setting',
    "Change one of an installed app's own settings: for this session's project when the setting is kept per project, else for every project. get_settings (page apps) lists them with their values and what each accepts. The user approves it first.",
    {
      app: z.string().describe('The installed app, by its name or id'),
      setting: z.string().describe("The setting's id, as get_settings lists it"),
      value: z.union([z.string(), z.boolean(), z.null()]).describe('The new value; null unsets it')
    },
    async ({ app, setting, value }) => {
      const found = installationNamed(app)
      const fields = fieldsOf(found)
      const field = fields.find((f) => f.id === setting)
      if (!field) throw new Error(`${found.name} has no setting "${setting}". Its settings: ${fields.map((f) => f.id).join(', ') || 'none'}.`)
      const project = field.per === 'project' ? host.project : undefined
      if (field.per === 'project' && !project) throw new Error(`"${field.label}" is set for a project, and this session has none.`)
      const next = given(field, value)
      if (field.type === 'choice' && field.choices === 'server' && next !== null) {
        const choices = await settingChoices({ kind: 'installation', installationId: found.id }, field.id, project)
        if (!choices.some((c) => c.value === next)) throw new Error(`"${next}" is not a choice of "${field.label}". Choices: ${choices.map((c) => c.value).join(', ') || 'none'}.`)
      }
      const before = settingValue(field, found.settings, project)
      const change = `${found.name}, ${field.label} (${project ? 'this project' : 'every project'}): ${shown(next ?? (field.type === 'switch' ? false : undefined))}`
      if (before === (next ?? (field.type === 'switch' ? false : undefined))) return text(`Nothing changed: ${change} already.`)
      await host.write({ tool: 'set_app_setting', scope: project ? 'project' : 'app', change, action: { type: 'app.setting', installation: found.id, id: field.id, ...(project && { project }), value: next } })
      return text(`${change}. It was: ${shown(before)}. Settings: ${settingsLink({ kind: 'page', page: `app:${found.id}`, row: `setting:${field.id}` })}`)
    }
  )
}
