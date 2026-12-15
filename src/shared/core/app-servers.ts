import type { AgentProfile } from './profiles'
import { hasAppTools } from './no-profile'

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

/** The app's MCP servers a chat's agent gets, by the name it knows them under, with their URL: all of them with any profile. */
export function chatMcpServers(profile: Pick<AgentProfile, 'id'>, urls: McpUrls): Partial<Record<AppServer, string>> {
  const servers: Partial<Record<AppServer, string>> = {}
  if (hasAppTools(profile)) for (const server of Object.keys(URL_OF) as AppServer[]) servers[server] = urls[URL_OF[server]]
  return servers
}

/** Matches the tool names of the app's servers (`mcp__qa__record_check`); every one of them, whether or not this chat has it. */
export const APP_TOOL = /^mcp__(playwright|qa|settings)__/

export const isAppServer = (name: string): name is AppServer => Object.hasOwn(URL_OF, name)
