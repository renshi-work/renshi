import type { AgentItem, ProviderId } from '../../../shared/core/agents'
import type { AgentProfile } from '../../../shared/core/profiles'
import type { RunnerChat, RunnerHost } from './runner'

type ToolRow = Extract<AgentItem, { kind: 'tool' }>

/** One call the runner made, in order: `[method, ...arguments]`. */
export type RunnerCall = [string, ...unknown[]]

export interface FakeRunnerHost {
  host: RunnerHost
  /** Every call the runner made, in order. */
  calls: RunnerCall[]
  /** The transcript as the calls leave it, by the rules core's `Chat` applies (without Stop, which is the chat's). */
  items: AgentItem[]
  /** The tool rows, without their times. */
  rows(): Array<Omit<ToolRow, 'ts'>>
}

/**
 * A `RunnerHost` for the runners' tests: it records every call and keeps the transcript the way the chat merges it, so
 * a test feeds a runner its SDK's messages or events and reads the rows they leave.
 */
export function fakeRunnerHost(provider: ProviderId, chat: Partial<RunnerChat> = {}): FakeRunnerHost {
  const calls: RunnerCall[] = []
  const items: AgentItem[] = []
  const record =
    (name: string, result?: unknown) =>
    (...args: unknown[]) => {
      calls.push([name, ...args])
      return result
    }
  const host: RunnerHost = {
    session: { id: 's1', cwd: '/work/shop' },
    chat: { provider, permissionMode: 'ask', status: 'running', ...chat },
    mcpUrls: { browser: 'http://mcp/browser', report: 'http://mcp/report', settings: 'http://mcp/settings', apps: 'http://mcp/app', token: '' },
    profile: { id: 'builtin:qa', name: 'QA', tools: { browser: true, results: true, artifacts: true } } as AgentProfile,
    env: () => ({}),
    appRepository: () => undefined,
    skillsPluginDir: () => '/data/agent-context/shop',
    connectors: () => ({ servers: [], exclude: [] }),
    briefing: () => '',
    briefingChanged: () => false,
    briefingDelivered: record('briefingDelivered'),
    prepareContext: () => ({}),
    upsert(item, opts) {
      calls.push(opts ? ['upsert', item, opts] : ['upsert', item])
      if (item.kind === 'tool' && item.status !== 'running') throw new Error(`A runner ended ${item.id} through upsert.`)
      const index = items.findIndex((i) => i.id === item.id)
      const existing = items[index]
      if (!existing) items.push(item)
      else if (existing.kind === 'tool' && item.kind === 'tool') {
        items[index] = { ...existing, status: item.status, output: item.output ?? existing.output, name: item.name || existing.name, input: item.input ?? existing.input }
      } else items[index] = { ...item, ts: existing.ts }
    },
    toolEnded(id, result) {
      calls.push(['toolEnded', id, result])
      const index = items.findIndex((i) => i.id === id)
      const existing = items[index]
      const { status, output, parent, call } = result
      if (existing?.kind === 'tool') {
        items[index] = { ...existing, status, output: output ?? existing.output, name: call?.name || existing.name, input: call?.input ?? existing.input }
      } else {
        items.push({ id, kind: 'tool', name: call?.name ?? '', input: call?.input, status, ...(output !== undefined && { output }), ts: Date.now(), ...(parent && { parent }) })
      }
    },
    toolInBackground(id) {
      calls.push(['toolInBackground', id])
      const index = items.findIndex((i) => i.id === id)
      const existing = items[index]
      if (existing?.kind === 'tool') items[index] = { ...existing, background: true }
      else items.push({ id, kind: 'tool', name: '', input: undefined, status: 'running', ts: Date.now(), background: true })
    },
    notice: record('notice'),
    setProviderSessionId: record('setProviderSessionId'),
    conversationAt: record('conversationAt'),
    setContextUsage: record('setContextUsage'),
    addUsage: record('addUsage'),
    setCommands: record('setCommands'),
    reportCommands: record('reportCommands'),
    turnEnded: record('turnEnded'),
    requestPermission: async (...args) => {
      calls.push(['requestPermission', ...args])
      return 'deny'
    },
    askQuestions: async (...args) => {
      calls.push(['askQuestions', ...args])
      return null
    },
    setBackground: record('setBackground'),
    setMcpServers: record('setMcpServers'),
    turnStarted: record('turnStarted')
  }
  return {
    host,
    calls,
    items,
    rows: () => items.filter((i): i is ToolRow => i.kind === 'tool').map(({ ts: _ts, ...row }) => row)
  }
}
