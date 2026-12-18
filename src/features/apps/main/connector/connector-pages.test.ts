import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CallRow } from '../../../interactive-results/shared'
import type { AppConnectorState } from '../../shared'

/** A chat's pages of its connectors: found by the tool's `_meta.ui`, each agent's call matched to its row. */

const state = vi.hoisted(() => ({
  connector: undefined as AppConnectorState | undefined,
  calls: [] as unknown[][]
}))

const ui = (visibility?: string[]) => ({ ui: { resourceUri: 'ui://charts/chart.html', ...(visibility && { visibility }) } })
const TOOLS = [
  { name: 'show_chart', inputSchema: { type: 'object' }, _meta: ui(['model', 'app']) },
  { name: 'save_chart', inputSchema: { type: 'object' }, _meta: ui(['app']) },
  { name: 'list_charts', inputSchema: { type: 'object' } },
  { name: 'remove_chart', inputSchema: { type: 'object' } }
]

vi.mock('../keys/holders', () => ({ holder: () => ({ connectors: state.connector && { default: state.connector } }) }))
vi.mock('./connector', () => ({
  asksOf: () => undefined,
  forAgent: (tool: { _meta?: { ui?: { visibility?: string[] } } }) => !tool._meta?.ui?.visibility || tool._meta.ui.visibility.includes('model'),
  connectorLive: async () => ({ tools: TOOLS }),
  readConnectorResource: async (id: string, server: string, uri: string, sessionId: string) => ({ contents: [{ uri, text: `${id} ${server} ${sessionId}` }] }),
  callConnectorTool: async (...args: unknown[]) => (state.calls.push(args), { content: [{ type: 'text', text: 'saved' }], _meta: { x: 1 } })
}))

const { ConnectorPages } = await import('./connector-pages')

/** A name DeepSeek cuts to 32 characters. */
const LONG = 'charts_of_the_whole_acme_company_x'

let running: CallRow[]
const pages = () =>
  new ConnectorPages({
    connectors: () => [
      { installationId: 'h1', server: 'default', name: 'charts_acme' },
      { installationId: 'h2', server: 'charts', name: LONG }
    ],
    target: () => ({ sessionId: 's1', permissionMode: () => 'ask', apps: {} }) as never,
    running: () => running
  })
const answer = (text: string) => ({ content: [{ type: 'text' as const, text }] })
const row = (id: string, input: unknown = { city: 'Ghent' }, name = 'mcp__charts_acme__show_chart'): CallRow => ({ id, name, input })

beforeEach(() => {
  running = []
  state.connector = undefined
  state.calls = []
})

describe('a tool’s page', () => {
  it('is the page its connector’s tool names, under the server as the row names it', async () => {
    const source = pages()
    expect(await source.page('mcp__charts_acme__show_chart')).toEqual({ server: 'charts_acme', uri: 'ui://charts/chart.html' })
    expect(await source.page('mcp__charts_acme__list_charts')).toBeUndefined()
    expect(await source.page('mcp__other__show_chart')).toBeUndefined()
    // DeepSeek's row, its server's name cut.
    const cut = LONG.slice(0, 32)
    expect(await source.page(`mcp__${cut}__show_chart`)).toEqual({ server: cut, uri: 'ui://charts/chart.html' })
    expect(source.owns(cut) && source.owns('charts_acme') && !source.owns('other')).toBe(true)
    expect(await source.read(cut, 'ui://charts/chart.html')).toEqual({ contents: [{ uri: 'ui://charts/chart.html', text: 'h2 charts s1' }] })
  })

  it('gives the page the tools it may see, none set Off', async () => {
    state.connector = { access: { remove_chart: 'off' } }
    expect(await pages().tools('charts_acme')).toEqual([
      { name: 'show_chart', visibility: ['model', 'app'] },
      { name: 'save_chart', visibility: ['app'] },
      { name: 'list_charts' }
    ])
    expect(await pages().tools('other')).toEqual([])
  })

  it('calls a tool for the page through the connector’s rules, as a page’s call', async () => {
    expect(await pages().call('charts_acme', 'save_chart', { city: 'Ghent' })).toEqual({ content: [{ type: 'text', text: 'saved' }], _meta: { x: 1 } })
    expect(state.calls[0].slice(0, 5)).toEqual(['h1', 'default', 'charts_acme', expect.anything(), { name: 'save_chart', args: { city: 'Ghent' }, page: true }])
    await expect(pages().call('other', 'save_chart', {})).rejects.toThrow()
  })
})

describe('matching a call to its row', () => {
  it('by the id Claude Code or Copilot sends', () => {
    const source = pages()
    source.called({ server: 'charts_acme', tool: 'show_chart', args: { city: 'Ghent' }, meta: { 'claudecode/toolUseId': 'toolu_1' } })(answer('one'))
    source.called({ server: 'charts_acme', tool: 'show_chart', args: { city: 'Ghent' }, meta: { 'com.github.copilot/toolCallId': 'tc_2' } })(answer('two'))
    expect(source.result(row('tc_2'))).toEqual(answer('two'))
    expect(source.result(row('toolu_1'))).toEqual(answer('one'))
    // Each answer goes once.
    expect(source.result(row('toolu_1'))).toBeUndefined()
  })

  it('for Codex and DeepSeek, by server, tool and arguments: the first running row no other call took', () => {
    const source = pages()
    running = [row('a', { b: 1, a: 2 }), row('b', { a: 2, b: 1 }), row('c', { a: 3 })]
    const first = source.called({ server: 'charts_acme', tool: 'show_chart', args: { a: 2, b: 1 } })
    const second = source.called({ server: 'charts_acme', tool: 'show_chart', args: { a: 2, b: 1 } })
    // The second ends first: each answer still goes to its own row.
    second(answer('second'))
    first(answer('first'))
    expect(source.result(running[1])).toEqual(answer('second'))
    expect(source.result(running[0])).toEqual(answer('first'))
    expect(source.result(running[2])).toBeUndefined()
  })

  it('takes, at the row’s end, the first call of the same arguments that had no row yet', () => {
    const source = pages()
    source.called({ server: 'charts_acme', tool: 'show_chart', args: { city: 'Ghent' } })(answer('Ghent'))
    source.called({ server: 'charts_acme', tool: 'show_chart', args: { city: 'Bruges' } })(answer('Bruges'))
    expect(source.result(row('x', { city: 'Bruges' }))).toEqual(answer('Bruges'))
    expect(source.result(row('y', { city: 'Ghent' }, 'mcp__charts_acme__list_charts'))).toBeUndefined()
    expect(source.result(row('y', { city: 'Ghent' }))).toEqual(answer('Ghent'))
  })

  it('never gives a row an answer that has not come, nor one of another connector', () => {
    const source = pages()
    running = [row('a')]
    source.called({ server: 'charts_acme', tool: 'show_chart', args: { city: 'Ghent' } })
    expect(source.result(row('a'))).toBeUndefined()
    source.called({ server: LONG, tool: 'show_chart', args: { city: 'Ghent' } })(answer('long'))
    expect(source.result(row('b'))).toBeUndefined()
    expect(source.result(row('c', { city: 'Ghent' }, `mcp__${LONG.slice(0, 32)}__show_chart`))).toEqual(answer('long'))
  })
})
