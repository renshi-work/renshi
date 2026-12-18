import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ToolPage } from '../../../shared/core/agents'
import type { CallRow, ConnectorSource, ResultContent, ResultResource, ResultSource } from '../shared'
import { ChatResults, resourcePage } from './chat-results'
import { ResultStore } from './store'

/** A chat's calls with a page: marked at their start, kept with their input and result, never called again. */

const URI = 'ui://mobbin/search.html'
const html = (text = '<p>gallery</p>'): ResultResource => ({
  contents: [{ uri: URI, mimeType: 'text/html;profile=mcp-app', text, _meta: { ui: { csp: { resourceDomains: ['https://mobbin.com'] } } } }]
})

let dir: string
let store: ResultStore
let marks: Array<[string, ToolPage | undefined]>
let calls: Array<[string, string, Record<string, unknown>]>
let events: string[]

function source(over: Partial<ResultSource> = {}): ResultSource {
  return {
    page: async (tool) => (tool === 'mcp__claude_ai_Mobbin__search_screens' ? { server: 'claude.ai Mobbin', uri: URI } : undefined),
    read: async () => html(),
    tools: async () => [{ name: 'search_screens' }, { name: 'save_content', visibility: ['app'] }, { name: 'delete_all', visibility: ['model'] }],
    call: async (server, tool, args) => (calls.push([server, tool, args]), { content: [{ type: 'text', text: 'saved' }] }),
    ...over
  }
}

const results = (from: ResultSource | null = source()) =>
  new ChatResults({
    source: () => from ?? undefined,
    store: () => store,
    mark: (callId, page) => marks.push([callId, page]),
    track: (event) => events.push(event)
  })

const search = { id: 'toolu_1', name: 'mcp__claude_ai_Mobbin__search_screens', input: { query: 'scheduled tasks' } }

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'renshi-chat-results-'))
  store = new ResultStore(dir)
  marks = []
  calls = []
  events = []
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('resourcePage', () => {
  it('takes the HTML of the page and the sites it declares, as text or base64', () => {
    expect(resourcePage(html(), URI)).toEqual({ html: '<p>gallery</p>', csp: { resourceDomains: ['https://mobbin.com'] } })
    const blob = { contents: [{ uri: URI, mimeType: 'text/html', blob: Buffer.from('<p>b</p>').toString('base64') }] }
    expect(resourcePage(blob, URI)).toEqual({ html: '<p>b</p>' })
  })

  it('takes nothing that is no HTML page', () => {
    expect(resourcePage({ contents: [{ uri: URI, mimeType: 'text/plain', text: 'hi' }] }, URI)).toBeUndefined()
    expect(resourcePage({ contents: [{ uri: URI, mimeType: 'text/html', text: '  ' }] }, URI)).toBeUndefined()
    expect(resourcePage({ contents: [] }, URI)).toBeUndefined()
    expect(resourcePage(undefined, URI)).toBeUndefined()
  })
})

describe('ChatResults', () => {
  it('marks a call whose server ships a page, keeps the page with the input, then the whole result', async () => {
    const chat = results()
    chat.started(search)
    await chat.ended('toolu_1', { result: { content: [], structuredContent: { screens: 8 } }, error: false })
    expect(marks).toEqual([['toolu_1', { server: 'claude.ai Mobbin' }]])
    expect(await chat.load('toolu_1')).toEqual({
      server: 'claude.ai Mobbin',
      uri: URI,
      input: { query: 'scheduled tasks' },
      result: { content: [], structuredContent: { screens: 8 } },
      html: '<p>gallery</p>',
      csp: { resourceDomains: ['https://mobbin.com'] }
    })
    expect(events).toEqual(['tool_page_read'])
  })

  it('says a page is shown again but at the first showing of a call started in this chat', () => {
    const chat = results()
    chat.started(search)
    expect([chat.reopening('toolu_1'), chat.reopening('toolu_1'), chat.reopening('toolu_kept_before')]).toEqual([false, true, true])
  })

  it('keeps the row’s text as the result when the agent gives no whole one', async () => {
    const chat = results()
    chat.started(search)
    await chat.ended('toolu_1', { output: 'It failed', error: true })
    expect((await chat.call('toolu_1'))?.result).toEqual({ content: [{ type: 'text', text: 'It failed' }], isError: true })
  })

  it('leaves alone a call without a page, an agent without pages and a tool that is no MCP tool', async () => {
    const chat = results()
    chat.started({ id: 'toolu_2', name: 'mcp__claude_ai_Linear__save_issue', input: {} })
    chat.started({ id: 'toolu_3', name: 'Bash', input: {} })
    results(null).started(search)
    await chat.ended('toolu_2', { output: 'ok', error: false })
    expect(marks).toEqual([])
    expect(await chat.load('toolu_2')).toBeUndefined()
  })

  it('takes the mark off when the page cannot be read: the row shows as any other', async () => {
    const chat = results(source({ read: async () => Promise.reject(new Error('offline')) }))
    chat.started(search)
    expect(await chat.load('toolu_1')).toBeUndefined()
    expect(marks).toEqual([
      ['toolu_1', { server: 'claude.ai Mobbin' }],
      ['toolu_1', undefined]
    ])
  })

  it('calls for the page only a tool its server lets pages call, on the call’s own server', async () => {
    const chat = results()
    chat.started(search)
    await chat.load('toolu_1')
    expect(await chat.callTool('toolu_1', 'save_content', { screen: 'Tempo' })).toEqual({ content: [{ type: 'text', text: 'saved' }] })
    expect(calls).toEqual([['claude.ai Mobbin', 'save_content', { screen: 'Tempo' }]])
    await expect(chat.callTool('toolu_1', 'delete_all', {})).rejects.toThrow('not available')
    await expect(chat.callTool('toolu_9', 'save_content', {})).rejects.toThrow()
    expect(calls).toHaveLength(1)
  })

  it('refuses every call of a page while its agent does not run', async () => {
    const chat = results()
    chat.started(search)
    await chat.load('toolu_1')
    const stopped = new ChatResults({ source: () => undefined, store: () => store, mark: () => {}, track: () => {} })
    await expect(stopped.callTool('toolu_1', 'save_content', {})).rejects.toThrow('not running')
    expect(await stopped.load('toolu_1')).toMatchObject({ html: '<p>gallery</p>' })
  })

  it('reads only `ui://` resources of the call’s server', async () => {
    const read: string[] = []
    const chat = results(source({ read: async (server, uri) => (read.push(`${server} ${uri}`), html()) }))
    chat.started(search)
    await chat.load('toolu_1')
    await chat.readResource('toolu_1', 'ui://mobbin/other.html')
    await expect(chat.readResource('toolu_1', 'https://mobbin.com/')).rejects.toThrow()
    await expect(chat.readResource('toolu_1', 'file:///etc/passwd')).rejects.toThrow()
    expect(read).toEqual([`claude.ai Mobbin ${URI}`, 'claude.ai Mobbin ui://mobbin/other.html'])
  })
})

describe('ChatResults with the apps’ connectors', () => {
  const chart: CallRow = { id: 'call_1', name: 'mcp__charts_acme__show_chart', input: { city: 'Ghent' } }
  const PASSED: ResultContent = { content: [{ type: 'text', text: 'A chart' }], structuredContent: { points: [1, 2] }, _meta: { at: 1 } }

  /** The connector `charts_acme`, its tool `show_chart` with a page; `asked` lists who was asked what. */
  function connector(asked: string[], over: Partial<ConnectorSource> = {}): ConnectorSource {
    return {
      owns: (server) => server === 'charts_acme',
      page: async (tool) => (asked.push(`connector page ${tool}`), tool === chart.name ? { server: 'charts_acme', uri: 'ui://charts/chart.html' } : undefined),
      read: async (_server, uri) => (asked.push(`connector read ${uri}`), html()),
      tools: async () => [{ name: 'show_chart' }, { name: 'save_chart', visibility: ['app'] }],
      call: async (server, tool, args) => (calls.push([server, tool, args]), { content: [{ type: 'text', text: 'saved' }] }),
      result: (row) => (asked.push(`connector result ${row.id}`), row.id === chart.id ? PASSED : undefined),
      ...over
    }
  }

  const composed = (asked: string[], from: Partial<ConnectorSource> = {}) =>
    new ChatResults({
      source: () => source({ page: async (tool) => (asked.push(`agent page ${tool}`), undefined), call: async () => (asked.push('agent call'), { content: [] }) }),
      connectors: () => connector(asked, from),
      store: () => store,
      mark: (callId, page) => marks.push([callId, page]),
      track: (event) => events.push(event)
    })

  it('asks the connector, never the agent, for a connector’s call, and keeps the result that passed through it', async () => {
    const asked: string[] = []
    const chat = composed(asked)
    chat.started(chart)
    // The agent's own result (DeepSeek's: text only) gives way to the whole one.
    await chat.ended('call_1', { output: 'A chart', error: false })
    expect(asked).toEqual([`connector page ${chart.name}`, 'connector read ui://charts/chart.html', 'connector result call_1'])
    expect(marks).toEqual([['call_1', { server: 'charts_acme' }]])
    expect((await chat.call('call_1'))?.result).toEqual(PASSED)
  })

  it('keeps the agent’s result when none was matched to the row', async () => {
    const chat = composed([], { result: () => undefined })
    chat.started(chart)
    await chat.ended('call_1', { result: { content: [], structuredContent: { from: 'agent' } }, error: false })
    expect((await chat.call('call_1'))?.result).toEqual({ content: [], structuredContent: { from: 'agent' } })
  })

  it('asks the agent for the calls of its own servers, and leaves a connector’s tool without a page alone', async () => {
    const asked: string[] = []
    const chat = composed(asked)
    chat.started(search)
    chat.started({ id: 'call_2', name: 'mcp__charts_acme__list_charts', input: {} })
    await chat.load('toolu_1')
    await chat.load('call_2')
    expect(asked).toEqual([`agent page ${search.name}`, 'connector page mcp__charts_acme__list_charts'])
  })

  it('sends a page’s tool call and reads through the connector, whether the agent runs or not', async () => {
    const asked: string[] = []
    const chat = composed(asked)
    chat.started(chart)
    await chat.load('call_1')
    const stopped = new ChatResults({ source: () => undefined, connectors: () => connector(asked), store: () => store, mark: () => {}, track: () => {} })
    expect(await stopped.tools('charts_acme')).toEqual([{ name: 'show_chart' }, { name: 'save_chart', visibility: ['app'] }])
    expect(await stopped.callTool('call_1', 'save_chart', { city: 'Ghent' })).toEqual({ content: [{ type: 'text', text: 'saved' }] })
    await stopped.readResource('call_1', 'ui://charts/other.html')
    expect(calls).toEqual([['charts_acme', 'save_chart', { city: 'Ghent' }]])
    expect(asked).not.toContain('agent call')
    expect(asked).toContain('connector read ui://charts/other.html')
  })
})

describe("SDK 1.6: an app's own tool's call, shown by the app's page", () => {
  const APP = { holder: 'mail-1', path: '/agent/review' as const, tool: 'draft_replies', title: 'Reply review' }
  const review = { id: 'toolu_9', name: 'mcp__mail_mail__draft_replies', input: { thread: 't1' } }
  let data: { value: unknown } | undefined
  const connectors = (): ConnectorSource => ({
    ...source(),
    owns: (server) => server === 'mail_mail',
    page: async (tool) => (tool === review.name ? { server: 'mail_mail', app: APP } : undefined),
    read: async () => {
      throw new Error('an app’s page is never read')
    },
    result: () => ({ content: [{ type: 'text', text: '3 drafts' }] }),
    data: () => data
  })
  const appResults = () => new ChatResults({ source: () => undefined, connectors, store: () => store, mark: (callId, page) => marks.push([callId, page]), track: () => {} })

  it('keeps the call with its app page, then what run gave, never a page of its own', async () => {
    data = { value: { drafts: 3 } }
    const chat = appResults()
    chat.started(review)
    await chat.ended(review.id, { error: false })
    expect(marks).toEqual([[review.id, { server: 'mail_mail', title: 'Reply review' }]])
    expect(await chat.load(review.id)).toBeUndefined()
    expect(await chat.call(review.id)).toEqual({
      server: 'mail_mail',
      uri: '',
      app: APP,
      input: { thread: 't1' },
      data: { drafts: 3 },
      result: { content: [{ type: 'text', text: '3 drafts' }] }
    })
  })

  it('shows the call as its row when what run gave is over 1 MB', async () => {
    data = { value: { big: 'x'.repeat(1024 * 1024) } }
    const chat = appResults()
    chat.started(review)
    await chat.ended(review.id, { error: false })
    expect(marks).toEqual([
      [review.id, { server: 'mail_mail', title: 'Reply review' }],
      [review.id, undefined]
    ])
    expect((await chat.call(review.id))?.data).toBeUndefined()
  })

  it("keeps the page's latest words for the agent, once told not again, after a restart too", async () => {
    data = undefined
    const chat = appResults()
    chat.started(review)
    await chat.ended(review.id, { error: false })
    expect(await chat.setContext('toolu_1', 'not an app’s call')).toBe(false)
    expect(await chat.setContext(review.id, '1 of 8 sent')).toBe(true)
    expect(await chat.setContext(review.id, '2 of 8 sent')).toBe(true)
    expect(chat.pendingContexts([review.id, 'other'])).toEqual([{ callId: review.id, holder: 'mail-1', tool: 'Reply review', text: '2 of 8 sent', at: expect.any(Number) }])
    chat.told([review.id])
    // Renshi started again: the same store, a new chat.
    const again = appResults()
    expect(again.pendingContexts([review.id])).toEqual([])
    // The same words again are nothing new; other words are.
    await again.setContext(review.id, '2 of 8 sent')
    expect(again.pendingContexts([review.id])).toEqual([])
    await again.setContext(review.id, '3 of 8 sent')
    expect(again.pendingContexts([review.id]).map((p) => p.text)).toEqual(['3 of 8 sent'])
  })

  it('puts the words back when the message that told them did not reach the agent, unless the page said more since', async () => {
    data = undefined
    const chat = appResults()
    chat.started(review)
    await chat.ended(review.id, { error: false })
    await chat.setContext(review.id, '4 of 8 sent')
    const before = chat.told([review.id])
    expect(chat.pendingContexts([review.id])).toEqual([])
    chat.untold(before)
    expect(chat.pendingContexts([review.id]).map((p) => p.text)).toEqual(['4 of 8 sent'])
    // Told again, then newer words: those wait, and putting back the older ones changes nothing.
    const again = chat.told([review.id])
    await chat.setContext(review.id, '5 of 8 sent')
    chat.untold(again)
    expect(chat.pendingContexts([review.id]).map((p) => p.text)).toEqual(['5 of 8 sent'])
  })
})
