import type { ProviderId } from '../../../shared/core/agents'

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

/**
 * Agents with an auto permission mode (Claude Code's: a classifier approves or blocks each action instead of asking), for
 * the models that have it (`ModelCapabilities.auto`).
 */
export const AUTO_MODE: Record<ProviderId, boolean> = { claude: true, codex: false, copilot: false, deepseek: false }

/**
 * Agents whose models only a chat tells (DeepSeek: asking would save a session in its history): a chat on its CLI's
 * default model goes out without waiting for the list, and the agent picks the model.
 */
export const MODELS_FROM_CHATS: Record<ProviderId, boolean> = { claude: false, codex: false, copilot: false, deepseek: true }

/**
 * Agents that work in a sandbox instead of asking before each action: they offer "Sandboxed" (the `ask` mode) and Full
 * access. Codex cannot ask at all (`codex exec`); DeepSeek asks only to leave its sandbox.
 */
export const SANDBOXED: Record<ProviderId, boolean> = { claude: false, codex: true, copilot: false, deepseek: true }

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

/**
 * Agents that get the app's skills listed in their briefing with their SKILL.md paths, having no way to load an extra
 * skill folder: Codex. Claude Code loads them as a plugin, Copilot through `skills.directories`, DeepSeek through its
 * launch patch (`customSkillDirs`).
 */
export const SKILLS_IN_BRIEFING: Record<ProviderId, boolean> = { claude: false, codex: true, copilot: false, deepseek: false }

/**
 * Agents that call a plugin when the message tags it (`[@Notion](plugin://notion@openai-curated-remote)`): Codex. The
 * composer's "@" lists Codex's plugins only in their chats; another agent gets the plugin's name alone.
 */
export const PLUGIN_MENTIONS: ReadonlySet<ProviderId> = new Set<ProviderId>(['codex'])

/** Agents whose sign-in can belong to several workspaces the user switches between, each with its own models: Codex (ChatGPT's). */
export const ACCOUNT_WORKSPACES: Record<ProviderId, boolean> = { claude: false, codex: true, copilot: false, deepseek: false }

/** Agents whose message can call a plugin with its tag (`[@name](plugin://id)`), so the "@" menu lists their plugins: Codex. */
export const PLUGIN_MENTIONS: ReadonlySet<ProviderId> = new Set(['codex'])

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

/**
 * Agents that get a skill's name with a hyphen for the colon after an app's short name (`testing-set-up`), in its file and
 * in the messages sent: DeepSeek, not tried with a colon, which the Agent Skills rules do not allow. Claude Code, Copilot
 * and Codex take it (`pnpm check:agents`). People always see the colon.
 */
export const PLAIN_SKILL_NAMES: Record<ProviderId, boolean> = { claude: false, codex: false, copilot: false, deepseek: true }

/** A message as its agent reads it: the apps' skills it calls (`names`: `testing:set-up`) by the names that agent has for them. */
export function plainSkillNames(provider: ProviderId, text: string, names: string[]): string {
  if (!PLAIN_SKILL_NAMES[provider]) return text
  const prefix = COMMAND_PREFIX[provider]
  return names.reduce((out, name) => out.replace(new RegExp(`(^|[\\s("'\`])\\${prefix}${name}(?![\\w:-])`, 'g'), (_, before: string) => `${before}${prefix}${name.replace(':', '-')}`), text)
}

/** The text that calls an app skill in a message: a Claude plugin skill, a Codex mention, a Copilot or DeepSeek slash. */
export function skillInvocation(provider: ProviderId, name: string, plugin: string): string {
  return `${COMMAND_PREFIX[provider]}${skillCommandName(provider, name, plugin)}`
}


/**
 * Agents that write for an app (`write` of `@renshi/app`, Settings' "Writing help"): Claude Code and Copilot, each a
 * quiet turn that keeps nothing. Codex keeps every thread in its history on disk (the email would stay there); DeepSeek
 * has no one-shot path.
 */
export const WRITE_AGENTS: Record<ProviderId, boolean> = { claude: true, codex: false, copilot: true, deepseek: false }

/** The agents asked to write when the app's setting names none, in order: those of the loadout first, then the others. */
export function writingAgents(loadout: readonly { provider: ProviderId }[]): ProviderId[] {
  const first = loadout.map((m) => m.provider).filter((p) => WRITE_AGENTS[p])
  return [...new Set([...first, ...PROVIDER_IDS.filter((p) => WRITE_AGENTS[p])])]
}
