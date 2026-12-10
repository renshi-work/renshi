import type { AgentProfile, ProfileTools } from './profiles'
import { isNoProfile } from './no-profile'

/** The app's own MCP servers, as the agents know them. */
export type AppServer = 'playwright' | 'qa' | 'settings'

/** A chat's endpoints on the app's tool server, each with the chat's token in its path (`/mcp/<token>/…`). */
export interface McpUrls {
  browser: string
  report: string
  settings: string
  /** The base of the installed apps' connectors: `<apps>/<installation id>/<name>` (see chatConnectors). */
  apps: string
  /** The chat's token, for an agent that sends it in a header instead (`bearerUrl`). */
  token: string
}

/**
 * One of a chat's URLs without its token (`/mcp/<token>/…` → `/mcp/…`), for an agent whose server config other
 * processes can read (Codex's command line): it sends the token as `Authorization: Bearer <token>`, which the tool
 * server takes for that form.
 */
export const bearerUrl = (url: string, token: string): string => (token ? url.replace(`/mcp/${token}/`, '/mcp/') : url)

/** Whether a profile gets any of the `qa` server's tools (downloads, findings, test runs, artifacts). */
export const usesQaServer = (tools: ProfileTools) => tools.browser || tools.results || tools.artifacts

/** Renshi's settings tools (tools/settings-server/): every chat with a profile; "No profile" runs the CLI as is. */
export const usesSettingsServer = (profile: Pick<AgentProfile, 'id'>) => !isNoProfile(profile)

/** Whether the chat's profile gets one of the app's servers. */
export function profileHasServer(profile: AgentProfile, server: AppServer): boolean {
  switch (server) {
    case 'playwright':
      return profile.tools.browser
    case 'qa':
      return usesQaServer(profile.tools)
    case 'settings':
      return usesSettingsServer(profile)
  }
}

/**
 * How long an agent waits on a tool of each app server, in seconds (unset: the agent's own default, 60 s for Codex and
 * for a Claude Code call with no response yet): `wait_for_download` waits up to 120 s, `run_tests` /
 * `wait_for_test_batch` up to 240 s, and the tools that ask (the settings writes, `call_app_api`, `check_app`'s keys, an
 * identity set to Ask) wait for the user, who may be in another session. Codex takes the seconds,
 * Claude Code and Copilot milliseconds (`codexMcpServers`, `claudeMcpServers`, `copilotMcpServers`).
 */
export const APP_SERVER_TIMEOUT_S: Record<AppServer, number | undefined> = { playwright: undefined, qa: 900, settings: 900 }

/** An app connector's tools set to Ask wait for the user in the app. */
export const CONNECTOR_TIMEOUT_S = 900

const URL_OF: Record<AppServer, Exclude<keyof McpUrls, 'apps' | 'token'>> = { playwright: 'browser', qa: 'report', settings: 'settings' }

/**
 * The app's MCP servers a chat's agent gets, by the name it knows them under, with their URL: the
 * browser only with the browser, the `qa` server when one of its tools is on, the settings tools
 * with any profile.
 */
export function chatMcpServers(profile: AgentProfile, urls: McpUrls): Partial<Record<AppServer, string>> {
  const servers: Partial<Record<AppServer, string>> = {}
  for (const server of Object.keys(URL_OF) as AppServer[]) if (profileHasServer(profile, server)) servers[server] = urls[URL_OF[server]]
  return servers
}

/** Matches the tool names of the app's servers (`mcp__qa__record_check`); every one of them, whether or not this chat has it. */
export const APP_TOOL = /^mcp__(playwright|qa|settings)__/

export const isAppServer = (name: string): name is AppServer => Object.hasOwn(URL_OF, name)
