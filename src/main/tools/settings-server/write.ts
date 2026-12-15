import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { z } from 'zod'
import type { Settings, SettingsAction } from '../../../shared/app-settings'
import { toolRegistrar, type ToolResult } from '../registrar'
import { applySettingsAction, getSettings, settingsPatch } from '../../settings'
import type { SettingsToolName } from './access'
import type { SettingsToolsContext } from './context'

/** The tools of the `settings` server: only the names listed in access.ts. */
export function settingsToolRegistrar(server: McpServer) {
  const register = toolRegistrar(server)
  return <S extends z.ZodRawShape>(name: SettingsToolName, description: string, inputSchema: S, handler: (args: z.infer<z.ZodObject<S>>) => Promise<ToolResult>) =>
    register(name, description, inputSchema, handler)
}

export interface Change {
  tool: SettingsToolName
  /** `project`: this session's project only (no question in a full-access chat). `app`: every project, always asked. */
  scope: 'app' | 'project'
  /** Asked even in a full-access chat, for a project change that reaches beyond the session (where new sessions work). */
  alwaysAsk?: true
  /** One plain line: what changes, shown in the approval. */
  change: string
  /** The full value when `change` shortens it (a script, a skill's text). */
  detail?: string
  action: SettingsAction
}

export const DECLINED = 'The user declined this change. Do not retry it; give them the settings link instead so they can do it themselves.'

/**
 * Makes one change the way the settings screens do (`applySettingsAction`): checked first, so
 * the user is never asked about a change that would be refused, then approved by the user
 * (except project changes in a full-access chat, unless `alwaysAsk`), then applied. Returns the settings before.
 */
export function settingsWriter(ctx: SettingsToolsContext) {
  return async ({ tool, scope, alwaysAsk, change, detail, action }: Change): Promise<{ before: Settings; settings: Settings }> => {
    settingsPatch(getSettings(), action)
    const ask = scope === 'app' || alwaysAsk || ctx.chat.permissionMode !== 'bypass'
    if (ask && !(await ctx.approve(`mcp__settings__${tool}`, { change, scope, ...(detail && { detail }) }))) throw new Error(DECLINED)
    return applySettingsAction(action)
  }
}
