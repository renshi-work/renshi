import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerAppTools } from './app'
import type { SettingsToolsContext } from './context'
import { registerProjectTools } from './project'
import { registerBookmarkTools } from './bookmarks'
import { registerSkillTools } from '../../../features/skills/main'
import { registerAgentTools } from '../../../features/agents/main'
import { registerAppSettingTools } from '../../../features/apps/main'
import { getSettings } from '../../settings'
import { sessionSkills } from '../../sessions/skills'
import { settingsWriter } from './write'
import { isNoProject } from '../../../shared/core/no-project'

export { registerAskTool } from './ask'
export type { AskToolContext, SettingsToolsContext } from './context'

/**
 * The agent's `settings` MCP server (in every chat with a profile): Renshi's settings, the session's project (none in
 * No project) and
 * the skill library, read and changed through the same settings actions as the Settings screens
 * (src/main/settings/). Which tool edits which setting, and which ones only the user changes, is
 * in access.ts. `ask_user` (Codex only) is its own entry of the gating table in mcp.ts.
 */
export function registerSettingsTools(server: McpServer, ctx: SettingsToolsContext) {
  registerAppTools(server, ctx)
  const project = isNoProject(ctx.session.project) ? undefined : ctx.session.project
  registerAppSettingTools(server, { project, write: settingsWriter(ctx) })
  registerAgentTools(server, { settings: getSettings, write: settingsWriter(ctx) })
  registerSkillTools(server, { project: ctx.session.project, settings: () => sessionSkills(ctx.session), write: settingsWriter(ctx) })
  // No project has no project settings: none of its tools (`get_project_settings`, environments, identities…).
  if (project) registerProjectTools(server, ctx)
  // Bookmarks are app-wide: every session keeps them.
  registerBookmarkTools(server, ctx)
}
