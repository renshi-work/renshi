import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { Download } from '../shared'
import type { SessionDownloads } from './session-downloads'
import { registerDownloadTools } from './tools'

const CHAT = 'chat-1' as ChatId

const done: Download = {
  kind: 'download',
  id: 'd1',
  dir: '/p/.renshi/downloads/x',
  createdAt: 0,
  file: 'invoice.pdf',
  mimeType: 'application/pdf',
  totalBytes: 2048,
  receivedBytes: 2048,
  state: 'completed',
  url: 'https://shop.example/invoice.pdf',
  page: { url: 'https://shop.example/orders/7', title: 'Order 7' },
  byAgent: true,
  capturedIn: CHAT
}

/** The agent's side: an MCP client talking to a server that has only the download tools. */
async function agentWith(downloads: Partial<SessionDownloads>) {
  const server = new McpServer({ name: 'qa', version: '0' })
  registerDownloadTools(server, { downloads: downloads as SessionDownloads, chatId: CHAT, signal: new AbortController().signal })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  const client = new Client({ name: 'agent', version: '0' })
  await client.connect(clientSide)
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args })
    return (result.content as { text: string }[])[0].text
  }
  return { client, call }
}

describe('download tools', () => {
  it('offers list_downloads and wait_for_download', async () => {
    const { client } = await agentWith({})
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual(['list_downloads', 'wait_for_download'])
  })

  it("list_downloads lists the session's downloads with their paths", async () => {
    const { call } = await agentWith({ list: () => [done] })
    expect(await call('list_downloads')).toMatch(/^- invoice\.pdf \(application\/pdf, 2\.0 KB, .*by the agent\) → \/p\/\.renshi\/downloads\/x\/invoice\.pdf$/)
  })

  it("wait_for_download waits for this chat's download, 30 s by default", async () => {
    const wait = vi.fn(async () => done)
    const { call } = await agentWith({ wait })
    expect(await call('wait_for_download', { name: '.pdf' })).toBe(
      'Downloaded invoice.pdf (application/pdf, 2.0 KB) to /p/.renshi/downloads/x/invoice.pdf, from https://shop.example/orders/7.'
    )
    expect(wait).toHaveBeenCalledWith(CHAT, '.pdf', 30_000, expect.any(AbortSignal))
  })

  it('tells the agent what to do when nothing was downloaded', async () => {
    const { call } = await agentWith({ wait: async () => null })
    expect(await call('wait_for_download', { timeoutSeconds: 5 })).toMatch(/^No file was downloaded within 5 s\./)
  })
})
