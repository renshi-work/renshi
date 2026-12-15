import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { SessionFindings } from './session-findings'
import { registerFindingTools, type FindingsPage } from './tools'

const CHAT = 'chat-1' as ChatId

/** The agent's side: an MCP client talking to a server that has only the reporting tools. */
async function agentWith(page: FindingsPage | undefined) {
  const add = vi.fn()
  const server = new McpServer({ name: 'qa', version: '0' })
  registerFindingTools(server, { findings: { add } as unknown as SessionFindings, chatId: CHAT, page: () => page })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  const client = new Client({ name: 'agent', version: '0' })
  await client.connect(clientSide)
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args })
    return (result.content as { text: string }[])[0].text
  }
  return { client, call, add }
}

const bug = { title: 'Pay crashes', severity: 'high', steps: ['Pay'], expected: 'Paid', actual: 'Crash' }

describe('reporting tools', () => {
  it('offers record_check and report_bug, saying a screenshot is attached', async () => {
    const tools = (await (await agentWith({ url: () => '', screenshot: async () => '' })).client.listTools()).tools
    expect(tools.map((t) => t.name)).toEqual(['record_check', 'report_bug'])
    expect(tools[1].description).toMatch(/screenshot of the current page is attached/)
  })

  it("record_check records a check for this chat at the agent's page", async () => {
    const { call, add } = await agentWith({ url: () => 'https://shop.test/login', screenshot: async () => '' })
    expect(await call('record_check', { title: 'Login works', status: 'pass' })).toBe('Recorded check (pass): Login works')
    expect(add).toHaveBeenCalledWith({ type: 'check', title: 'Login works', status: 'pass', details: undefined, url: 'https://shop.test/login' }, CHAT)
  })

  it('report_bug attaches a screenshot of the page, and keeps the bug when the screenshot fails', async () => {
    const { call, add } = await agentWith({ url: () => 'https://shop.test/cart', screenshot: async () => 'AAAA' })
    expect(await call('report_bug', bug)).toBe('Filed high bug: Pay crashes (screenshot attached)')
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'bug', url: 'https://shop.test/cart', screenshot: Buffer.from('AAAA', 'base64') }), CHAT)
    const failing = await agentWith({ url: () => 'https://shop.test/cart', screenshot: () => Promise.reject(new Error('gone')) })
    expect(await failing.call('report_bug', bug)).toBe('Filed high bug: Pay crashes (screenshot failed)')
    expect(failing.add).toHaveBeenCalledWith(expect.objectContaining({ screenshot: undefined }), CHAT)
  })

  it('report_bug without a page files it without a screenshot', async () => {
    const { call, add } = await agentWith(undefined)
    expect(await call('report_bug', bug)).toBe('Filed high bug: Pay crashes')
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ url: undefined, screenshot: undefined }), CHAT)
  })
})
