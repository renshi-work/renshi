import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { describe, expect, it, vi } from 'vitest'
import type { AgentArtifact, ArtifactComment, PageComment } from '../shared'
import type { AgentArtifactStore } from './store'
import { registerAgentArtifactTools, registerCreateArtifactTool, type OtherComments } from './tools'

const plan = { id: 'a1', path: 'plan.md', type: 'document', title: 'Plan' } as AgentArtifact
const comments = [
  { id: 'c-1', artifactId: 'a1', file: '', anchor: { type: 'text', quote: 'refund', prefix: '', suffix: '' }, body: 'More cases', status: 'sent', replies: [{ id: 'r', author: 'agent', body: 'Added', createdAt: 0 }] },
  { id: 'c-2', artifactId: 'a1', file: '', anchor: { type: 'file' }, body: 'Old', status: 'resolved', replies: [] }
] as unknown as ArtifactComment[]

const NO_FILES: OtherComments = { located: (path) => (path ? undefined : []), has: () => false, reply: () => {} }

/** The agent's side: an MCP client on a server with only the artifact tools, in the order the gating table registers them. */
async function agentWith(store: Partial<AgentArtifactStore>, files: OtherComments = NO_FILES) {
  const server = new McpServer({ name: 'qa', version: '0' })
  const artifacts = store as AgentArtifactStore
  registerCreateArtifactTool(server, { artifacts })
  registerAgentArtifactTools(server, { artifacts, files })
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

describe('agent artifact tools', () => {
  it('offers create_artifact, then the title and comment tools', async () => {
    const { client } = await agentWith({})
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name)).toEqual(['create_artifact', 'set_artifact_title', 'list_artifact_comments', 'reply_to_comment'])
  })

  it('create_artifact gives the path to write, a document by default', async () => {
    const create = vi.fn((name: string, type: string) => `/p/.renshi/artifacts/${name}${type === 'document' ? '.md' : ''}`)
    const { call } = await agentWith({ create })
    expect(await call('create_artifact', { name: 'plan', title: 'Plan' })).toBe('Write the markdown document to /p/.renshi/artifacts/plan.md')
    expect(create).toHaveBeenCalledWith('plan', 'document', 'Plan', undefined)
    expect(await call('create_artifact', { name: 'suite', type: 'folder' })).toBe("Write the folder's files under /p/.renshi/artifacts/suite/")
  })

  it('list_artifact_comments lists the unresolved ones with their replies, all of them on request', async () => {
    const { call } = await agentWith({ comments, list: [plan], pathOf: () => '/p/.renshi/artifacts/plan.md' })
    expect(await call('list_artifact_comments')).toBe('- c-1 [sent] /p/.renshi/artifacts/plan.md, on "refund": More cases\n  - You: Added')
    expect(await call('list_artifact_comments', { includeResolved: true })).toContain('- c-2 [resolved] /p/.renshi/artifacts/plan.md, on whole file: Old')
  })

  it('reply_to_comment answers as the agent', async () => {
    const reply = vi.fn()
    const { call } = await agentWith({ threads: { reply } as unknown as AgentArtifactStore['threads'] })
    expect(await call('reply_to_comment', { id: 'c-1', text: 'Done' })).toBe('Replied to c-1.')
    expect(reply).toHaveBeenCalledWith('c-1', 'Done', 'agent')
  })

  it('lists and answers the comments on project files with the same tools', async () => {
    const onFile = { id: 'c-9', anchor: { type: 'line', line: 4, end: 6, text: 'pay(order)\npay(order)' }, body: 'Why twice?', status: 'sent', replies: [], createdAt: 0 } satisfies PageComment
    const reply = vi.fn()
    const threads = { reply: vi.fn() }
    const files: OtherComments = {
      located: (path) => (!path || path === 'src/pay.ts' ? [{ comment: onFile, path: '/p/src/pay.ts', gone: !path }] : path === 'plan.md' ? [] : undefined),
      has: (id) => id === 'c-9',
      reply
    }
    const byPath = (path: string) => {
      if (path !== 'plan.md') throw new Error(`No artifact at ${path}.`)
      return plan
    }
    const { call } = await agentWith({ comments, list: [plan], pathOf: () => '/p/.renshi/artifacts/plan.md', byPath, threads: threads as unknown as AgentArtifactStore['threads'] }, files)
    const onPay = '/p/src/pay.ts, on lines 4-6 (`pay(order) …`): Why twice?'
    expect((await call('list_artifact_comments')).split('\n').filter((l) => l.startsWith('- c-'))).toEqual([
      '- c-1 [sent] /p/.renshi/artifacts/plan.md, on "refund": More cases',
      `- c-9 [sent, the file is not there now] ${onPay}`
    ])
    expect(await call('list_artifact_comments', { path: 'src/pay.ts' })).toBe(`- c-9 [sent] ${onPay}`)
    expect(await call('list_artifact_comments', { path: 'plan.md' })).toMatch(/^- c-1 /)
    expect(await call('list_artifact_comments', { path: 'nowhere.md' })).toContain('No artifact at nowhere.md.')
    await call('reply_to_comment', { id: 'c-9', text: 'Once now' })
    expect(reply).toHaveBeenCalledWith('c-9', 'Once now')
    expect(threads.reply).not.toHaveBeenCalled()
  })
})
