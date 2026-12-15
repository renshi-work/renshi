import type { PermissionMode, ProviderId } from '../../../shared/core/agents'

/** How the app names each agent, in the UI, the briefing and the report. */
export const AGENT_NAMES: Record<ProviderId, string> = { claude: 'Claude Code', codex: 'Codex', copilot: 'Copilot', deepseek: 'DeepSeek' }

/** Every agent, in the order the app lists them (derived from AGENT_NAMES, so none is missed). */
export const PROVIDER_IDS = Object.keys(AGENT_NAMES) as ProviderId[]

/** Every agent's name in one phrase: "Claude Code, Codex, Copilot or DeepSeek" (`and` for "… and DeepSeek"). */
export function agentList(conjunction: 'or' | 'and' = 'or'): string {
  const names = PROVIDER_IDS.map((id) => AGENT_NAMES[id])
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${conjunction} ${names[names.length - 1]}`
}

/** Each agent's own installation guide, linked from Settings → Agents while it is not installed. */
export const INSTALL_DOCS: Record<ProviderId, string> = {
  claude: 'https://code.claude.com/docs/en/setup',
  codex: 'https://developers.openai.com/codex/cli',
  copilot: 'https://docs.github.com/en/copilot/how-tos/set-up/install-copilot-cli',
  deepseek: 'https://github.com/deepseek-ai/deepseek-harness/tree/master/apps/cli'
}

/** Agents still in beta: a "Beta" pill follows their name where the user picks or sets one up (`AgentBetaBadge`). */
export const BETA_AGENTS: Record<ProviderId, boolean> = { claude: false, codex: false, copilot: false, deepseek: true }

/** Where to get Node.js, which agents installed with npm need (and DeepSeek's CLI a recent one). */
export const NODE_DOWNLOAD = 'https://nodejs.org/en/download'

/** Agents with a fast mode (Claude Code's: faster output from the same model). */
export const FAST_MODE: Record<ProviderId, boolean> = { claude: true, codex: false, copilot: false, deepseek: false }

/** Agents with an auto permission mode (Claude Code's: a classifier approves or blocks each action instead of asking). */
export const AUTO_MODE: Record<ProviderId, boolean> = { claude: true, codex: false, copilot: false, deepseek: false }

/**
 * Agents that stop one subagent while it works (Claude Code: its task, by the call that started it). Copilot only
 * cancels what it lists as background work; Codex has no subagents; DeepSeek's are not shown.
 */
export const SUBAGENT_STOP: Record<ProviderId, boolean> = { claude: true, codex: false, copilot: false, deepseek: false }

/**
 * Agents whose own conversation Renshi can copy up to a message for a branched chat (Claude Code's `forkSession`). The
 * others get the conversation as a file to read (the hand-over). Copilot's `sessions.fork` is experimental; Codex's SDK
 * and DeepSeek have none that stops at a message.
 */
export const EXACT_BRANCH: Record<ProviderId, boolean> = { claude: true, codex: false, copilot: false, deepseek: false }

/** Agents whose work left running in the background can be stopped (Claude's tasks, Copilot's `tasks.cancel`); `codex exec` lists none. */
export const BACKGROUND_STOP: Record<ProviderId, boolean> = { claude: true, codex: false, copilot: true, deepseek: false }

/**
 * Agents that ask the user through Renshi's `ask_user` tool (on the `settings` server), having no question tool of their
 * own Renshi can answer: Codex (`codex exec` cannot ask), DeepSeek (its CLI's ACP mode has none).
 */
export const ASK_TOOL: Record<ProviderId, boolean> = { claude: false, codex: true, copilot: false, deepseek: true }

/** Agents whose briefing says so when the chat's profile has no browser, as they go looking for one of their own: Claude Code. */
export const TOLD_NO_BROWSER: Record<ProviderId, boolean> = { claude: true, codex: false, copilot: false, deepseek: false }

/**
 * Agents that get the app's skills listed in their briefing with their SKILL.md paths, having no way to load an extra
 * skill folder: Codex. Claude Code loads them as a plugin, Copilot through `skills.directories`, DeepSeek through its
 * launch patch (`customSkillDirs`).
 */
export const SKILLS_IN_BRIEFING: Record<ProviderId, boolean> = { claude: false, codex: true, copilot: false, deepseek: false }

/** The permission mode an agent runs with: Auto becomes Auto-accept edits for an agent without it. */
export function agentPermission(provider: ProviderId, mode: PermissionMode): PermissionMode {
  return mode === 'auto' && !AUTO_MODE[provider] ? 'acceptEdits' : mode
}

/** What goes before a command's name in a message: Claude's, Copilot's and DeepSeek's "/", Codex's "$" (a mention). */
export const COMMAND_PREFIX: Record<ProviderId, '/' | '$'> = { claude: '/', codex: '$', copilot: '/', deepseek: '/' }

/** An app skill's command name: inside the `plugin` Claude plugin for Claude Code, bare for the others. */
export function skillCommandName(provider: ProviderId, name: string, plugin: string): string {
  switch (provider) {
    case 'claude':
      return `${plugin}:${name}`
    case 'codex':
    case 'copilot':
    case 'deepseek':
      return name
  }
}

/** The text that calls an app skill in a message: a Claude plugin skill, a Codex mention, a Copilot or DeepSeek slash. */
export function skillInvocation(provider: ProviderId, name: string, plugin: string): string {
  return `${COMMAND_PREFIX[provider]}${skillCommandName(provider, name, plugin)}`
}

