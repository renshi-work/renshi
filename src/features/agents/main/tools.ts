import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { ProviderId } from '../../../shared/core/agents'
import { settingsLink } from '../../../shared/core/settings-links'
import { text, toolRegistrar, type ToolResult } from '../../../main/tools/registrar'
import {
  AGENT_NAMES,
  agentList,
  CONNECTIONS,
  catalogModel,
  effortName,
  fastOption,
  modelKnown,
  fitOptions,
  launchOptions,
  modelCapabilities,
  startingEffort,
  LOADOUT_SIZE,
  PROVIDER_IDS,
  activeConnection,
  connectionModels,
  fieldValue,
  type AgentAction,
  type LoadoutModel,
  type AgentSettings as Settings
} from '../shared'
import { agentCatalogs } from './catalog'
import { connectionProblem, savedSecrets } from './connections'
import { userOnlyField } from './settings'

/** The agents' tools of the agent's `settings` server, in their registration order (core's access.ts lists them). */
export const AGENT_TOOLS = ['set_default_models', 'set_agent_connection', 'set_agent_models'] as const

export type AgentToolName = (typeof AGENT_TOOLS)[number]

/** One change an agents' tool asks for: core's `settingsWriter` checks it, asks the user, then applies the action. */
export interface AgentChange {
  tool: AgentToolName
  /** Always `app`: the models and connections reach every project. */
  scope: 'app'
  /** One plain line: what changes, shown in the approval. */
  change: string
  action: AgentAction
}

/** What the agents' tools need from the chat whose agent calls them (core's settings server gives it, main/tools/settings-server). */
export interface AgentToolsHost {
  /** The settings as they are now. */
  settings(): Settings
  /** Checked, approved by the user, then applied; throws (declined, refused) with the words the agent gets. */
  write(change: AgentChange): Promise<unknown>
}

const AGENTS = PROVIDER_IDS as [ProviderId, ...ProviderId[]]

/**
 * The default models and how each agent signs in (never its secrets or addresses), for the agent. Every change is a
 * settings action the user approves, even in full-access chats: it reaches every project.
 */
export function registerAgentTools(server: McpServer, host: AgentToolsHost) {
  const register = toolRegistrar(server)
  const tool = <S extends z.ZodRawShape>(name: AgentToolName, description: string, inputSchema: S, handler: (args: z.infer<z.ZodObject<S>>) => Promise<ToolResult>) =>
    register(name, description, inputSchema, handler)
  const write = (change: AgentChange) => host.write(change)

  tool(
    'set_default_models',
    `Set the loadout: the models offered first in every model picker (at most ${LOADOUT_SIZE}), the first one being the default for new sessions (each agent's first model becomes its default). Only models the agent's connection offers: get_settings lists them, each with its effort levels and "fast" when it has a fast mode. Replaces the whole loadout. The user approves it first.`,
    {
      models: z
        .array(
          z.object({
            provider: z.enum(AGENTS),
            model: z.string(),
            effort: z.string().optional().describe("One of the model's levels (get_settings). Default: what the loadout has for this model, else the agent's default effort, lowered to a level the model has. Leave it out for a model with no effort levels"),
            fast: z.boolean().optional().describe("The model's fast mode (faster output, uses more of the user's plan). Default: what the loadout has for this model, else off")
          })
        )
        .min(1)
        .max(LOADOUT_SIZE)
        .describe('The whole loadout, in order')
    },
    async ({ models }) => {
      const settings = host.settings()
      const catalogs = agentCatalogs()
      const loadout = models.map((m) => {
        const offered = offeredModels(settings, m.provider)
        // One of the model's other names ("opus") is the model it stands for.
        const model = offered?.includes(m.model) ? m.model : (catalogModel(catalogs, m.provider, m.model)?.id ?? m.model)
        if (offered && !offered.includes(model)) throw new Error(`${AGENT_NAMES[m.provider]} does not offer "${m.model}" with its connection. Models: ${offered.join(', ')}.`)
        const can = modelCapabilities(catalogs, m.provider, model)
        // A model no list describes: nothing says what it takes, so its effort and Fast are kept as asked.
        if (modelKnown(catalogs, m.provider, model)) {
          if (m.effort && can.efforts.length && !can.efforts.includes(m.effort)) throw new Error(`"${m.model}" has no effort "${m.effort}". Levels: ${can.efforts.join(', ')}.`)
          if (m.effort && !can.efforts.length) throw new Error(`"${m.model}" has no effort levels: leave effort out.`)
          if (m.fast && !can.fast) throw new Error(`"${m.model}" has no fast mode.`)
        }
        const saved = settings.loadout.find((l) => l.provider === m.provider && (l.model === model || l.model === m.model))
        return fitOptions(catalogs, {
          provider: m.provider,
          model,
          effort: m.effort || saved?.effort || settings.agents[m.provider].effort || startingEffort(catalogs, m.provider, model),
          fast: m.fast ?? saved?.fast ?? false
        })
      })
      const twice = loadout.find((m, i) => loadout.findIndex((l) => l.provider === m.provider && l.model === m.model) !== i)
      if (twice) throw new Error(`"${twice.model}" is in the list twice. Each model goes in once.`)
      const change = `Default models: ${loadout.map((m, i) => `${i + 1}. ${AGENT_NAMES[m.provider]} ${m.model}${optionsText(m)}`).join(', ')}; the first is the default`
      await write({ tool: 'set_default_models', scope: 'app', change, action: { type: 'loadout', loadout } })
      return text(`Done. Settings: ${settingsLink({ kind: 'page', page: 'models', row: 'loadout' })}`)
    }
  )

  tool(
    'set_agent_connection',
    `Switch how an agent (${agentList()}) reaches its models: its own sign-in, an API key, a cloud (Bedrock, Vertex AI, Foundry, Azure) or a gateway, with the non-secret fields you can fill (region, profile, project id). You never set a secret, a URL or an endpoint: the user enters those from the Agents link you give them. get_settings lists the choices and their fields. Applies from the agents' next start. The user approves it first.`,
    {
      agent: z.enum(AGENTS),
      method: z.string().describe('A connection id, as get_settings lists them'),
      values: z.record(z.string(), z.string()).optional().describe('Non-secret field key → value')
    },
    async ({ agent, method, values = {} }) => {
      const def = CONNECTIONS[agent].find((c) => c.id === method)
      if (!def) throw new Error(`Unknown connection "${method}". Choices: ${CONNECTIONS[agent].map((c) => `${c.id} (${c.label})`).join(', ')}.`)
      for (const key of Object.keys(values)) {
        const field = def.fields.find((f) => f.key === key)
        if (field && userOnlyField(field)) throw new Error(`${field.label} is entered by the user: give them ${agentLink(agent)}`)
      }
      const filled = Object.entries(values).map(([k, v]) => `${def.fields.find((f) => f.key === k)?.label ?? k} ${v}`)
      const change = `${AGENT_NAMES[agent]} connects with ${def.label}${filled.length ? ` (${filled.join(', ')})` : ''}`
      await write({ tool: 'set_agent_connection', scope: 'app', change, action: { type: 'agent-connection', provider: agent, method, values } })
      const left = def.fields.filter((f) => userOnlyField(f) && !f.optional).map((f) => f.label)
      const problem = connectionProblem(agent)
      return text(
        `${change}.${left.length || problem ? ` The user still enters ${left.join(', ') || problem}` : ''} Settings: ${agentLink(agent)}`
      )
    }
  )

  tool(
    'set_agent_models',
    `Set the model ids an agent (${agentList()}) offers with a gateway or cloud connection that takes a list of its own (get_settings says which, with "set_agent_models" on its Models line): ids only, never a key or an address. Replaces the list; an empty list clears it (then any model id goes). Applies to the model pickers and new chats. The user approves it first.`,
    {
      agent: z.enum(AGENTS),
      models: z.array(z.string()).describe('The whole list of model ids, e.g. ["gpt-5.2", "o4-mini"]'),
      method: z.string().optional().describe("A connection id, as get_settings lists them; default: the agent's current one")
    },
    async ({ agent, models, method }) => {
      const id = method ?? activeConnection(host.settings().connections, agent).def.id
      const def = CONNECTIONS[agent].find((c) => c.id === id)
      const clean = [...new Set(models.map((m) => m.trim()).filter(Boolean))]
      const change = `${AGENT_NAMES[agent]}'s models with ${def?.label ?? id}: ${clean.length ? clean.join(', ') : 'cleared (any model id goes)'}`
      await write({ tool: 'set_agent_models', scope: 'app', change, action: { type: 'agent-models', provider: agent, method: id, models: clean } })
      return text(`${change}. Settings: ${agentLink(agent)}`)
    }
  )
}

/** An agent's tab in Settings → Agents, at its sign-in and API keys. */
const agentLink = (provider: ProviderId) => settingsLink({ kind: 'page', page: 'agents', row: `agent:${provider}` })

/** The models an agent's connection offers, or undefined when any id goes (a custom list left empty). */
function offeredModels(settings: Settings, provider: ProviderId): string[] | undefined {
  const { catalog, models } = connectionModels(settings.connections, provider)
  const listed = catalog ? agentCatalogs()[provider].models.map((m) => m.id) : []
  // Its current choices too: an agent may stop listing a model the user keeps.
  const kept = catalog ? settings.loadout.filter((m) => m.provider === provider && !catalogModel(agentCatalogs(), provider, m.model)).map((m) => m.model) : []
  const all = [...new Set([...listed, ...models, ...kept])]
  return all.length ? all : undefined
}

/** " (High, Fast)": a loadout model's options, as far as the model has them, named as its agent names them. */
function optionsText(m: LoadoutModel): string {
  const catalogs = agentCatalogs()
  const { effort, fast } = fitOptions(catalogs, m)
  const levels = modelCapabilities(catalogs, m.provider, m.model).efforts.length > 0 || (!modelKnown(catalogs, m.provider, m.model) && !!effort)
  const options = [levels ? effortName(catalogs, m.provider, m.model, effort) : '', fast ? fastOption(catalogs, m.provider, m.model).name : ''].filter(Boolean)
  return options.length ? ` (${options.join(', ')})` : ''
}

/** "gpt-6-sol [low, medium, high; fast]": a model with its effort levels and fast mode. */
function modelLine(provider: ProviderId, id: string): string {
  const can = modelCapabilities(agentCatalogs(), provider, id)
  return `${id} [${can.efforts.join(', ') || 'no effort levels'}${can.fast ? '; fast' : ''}]`
}

/** get_settings' lines for the Default models page (the loadout) and the Agents page (each agent's connection). */
export function agentSettingsLines(settings: Settings): { models: string[]; agents: string[] } {
  const models = [`Loadout (set_default_models), the first one is the default:`]
  // The values set_default_models takes ("xhigh", not "Extra high").
  for (const [i, m] of settings.loadout.entries()) {
    const { effort, fast } = launchOptions(settings, agentCatalogs(), m)
    models.push(`  ${i + 1}. ${AGENT_NAMES[m.provider]} ${m.model} [${[effort ? `effort ${effort}` : 'no effort levels', fast && 'fast on'].filter(Boolean).join('; ')}]`)
  }

  const agents: string[] = []
  for (const provider of PROVIDER_IDS) {
    const { def, connection } = activeConnection(settings.connections, provider)
    const offered = offeredModels(settings, provider)
    const secrets = savedSecrets(provider)
    agents.push(`### ${AGENT_NAMES[provider]}`)
    agents.push(`- Connects with: ${def.id} (${def.label})${connectionProblem(provider) ? `. Not ready: ${connectionProblem(provider)}` : ''}`)
    agents.push(`- Where the user signs in, views and changes its API keys and other fields: ${agentLink(provider)}`)
    for (const field of def.fields) {
      const value = field.secret ? (secrets.includes(`${def.id}:${field.key}`) ? 'saved' : 'not saved') : fieldValue(connection, def, field) || '(empty)'
      agents.push(`  - ${field.label} (${field.key}): ${value}${userOnlyField(field) ? ', USER ONLY' : ''}${field.optional ? ', optional' : ''}`)
    }
    agents.push(`- Other connections (set_agent_connection): ${CONNECTIONS[provider].filter((c) => c.id !== def.id).map((c) => `${c.id} (${c.label}; fields ${c.fields.map((f) => `${f.key}${userOnlyField(f) ? '*' : ''}`).join(', ') || 'none'})`).join('; ')}. * = entered by the user`)
    const ownList = def.models === 'custom' || def.models === 'catalog+custom' ? ' (set_agent_models)' : ''
    agents.push(`- Models${ownList}: ${offered?.map((id) => modelLine(provider, id)).join(', ') ?? 'any id'}`)
  }
  return { models, agents }
}
