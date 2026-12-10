import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { TestBatch, TestCatalog } from '../shared'
import type { SessionTests } from './session-tests'
import { registerTestTools } from './tools'

const CHAT = 'chat-1' as ChatId

const catalog: TestCatalog = {
  config: 'playwright.config.ts',
  tests: [{ id: 'c1', title: 'signs in', describes: ['Login'], file: 'e2e/login.spec.ts', line: 4, column: 1, tags: ['smoke'], projects: [] }],
  projects: [],
  listedAt: 0,
  errors: []
}

const running = {
  kind: 'test-batch',
  id: 'b1',
  dir: '/p/b1',
  createdAt: 0,
  number: 3,
  status: 'running',
  config: 'playwright.config.ts',
  command: 'npx playwright test --config=playwright.config.ts e2e/login.spec.ts:4',
  selected: true,
  byAgent: true,
  log: 'output.log',
  runs: [{ caseId: 'c1', title: 'signs in', describes: ['Login'], file: 'e2e/login.spec.ts', line: 4, status: 'running', results: [] }]
} satisfies TestBatch

/** The agent's side: an MCP client talking to a server that has only the test tools. */
async function agentWith(tests: Partial<SessionTests>, approveRun: (toolName: string, change: string) => Promise<boolean> = async () => true) {
  const server = new McpServer({ name: 'qa', version: '0' })
  registerTestTools(server, { tests: { listed: () => null, ...tests } as SessionTests, chatId: CHAT, signal: new AbortController().signal, approveRun })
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

describe('test tools', () => {
  it('offers list_test_cases, run_tests and wait_for_test_batch', async () => {
    const { client } = await agentWith({})
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name)).toEqual(['list_test_cases', 'run_tests', 'wait_for_test_batch'])
  })

  it('list_test_cases lists the matching cases with their ids', async () => {
    const { call } = await agentWith({ list: async () => catalog })
    expect(await call('list_test_cases', { query: '@smoke' })).toContain('- c1 · Login › signs in · e2e/login.spec.ts:4 · @smoke')
  })

  it("run_tests refuses ids it does not know, and runs the others as this chat's agent", async () => {
    const run = vi.fn(async () => running)
    const waitForBatch = vi.fn(async () => running)
    const { call } = await agentWith({ list: async () => catalog, run, waitForBatch })
    expect(await call('run_tests', { caseIds: ['nope'] })).toMatch(/Unknown test case ids: nope/)
    expect(await call('run_tests')).toMatch(/Give caseIds/)
    const answer = await call('run_tests', { caseIds: ['c1'], waitSeconds: 5 })
    expect(run).toHaveBeenCalledWith(['c1'], CHAT)
    expect(waitForBatch).toHaveBeenCalledWith(3, 5000, expect.any(AbortSignal))
    expect(answer).toMatch(/^# Playwright test batch #3: running\nYou ran a selection of the tests/)
    expect(answer).toMatch(/Still running\. Call wait_for_test_batch with batch 3 to wait for the end\.$/)
  })

  it('run_tests with all runs the whole suite', async () => {
    const run = vi.fn(async () => running)
    const { call } = await agentWith({ run, waitForBatch: async () => running })
    await call('run_tests', { all: true })
    expect(run).toHaveBeenCalledWith([], CHAT)
  })

  describe("running the project's code", () => {
    const declined = vi.fn(async () => false)

    it('run_tests asks first, and a denial runs nothing', async () => {
      const run = vi.fn(async () => running)
      const list = vi.fn(async () => catalog)
      const { call } = await agentWith({ list, run }, declined)
      expect(await call('run_tests', { all: true })).toBe("The user declined running the project's code. Do not retry; ask them to run it from Test Results.")
      expect(declined).toHaveBeenLastCalledWith('mcp__qa__run_tests', 'Run the whole test suite')
      expect(run).not.toHaveBeenCalled()
      expect(list).not.toHaveBeenCalled()
    })

    it('list_test_cases asks only when Playwright lists the tests again', async () => {
      const approve = vi.fn(async () => true)
      const list = vi.fn(async () => catalog)
      const { call } = await agentWith({ list, listed: () => catalog }, approve)
      await call('list_test_cases')
      expect(approve).not.toHaveBeenCalled()
      await call('list_test_cases', { refresh: true })
      expect(approve).toHaveBeenCalledWith('mcp__qa__list_test_cases', 'List the test cases again (Playwright loads every test file)')
      expect(list).toHaveBeenLastCalledWith(true)
    })

    it('list_test_cases declined answers from the last listing, or says so when there is none', async () => {
      const list = vi.fn(async () => catalog)
      const cached = await agentWith({ list, listed: () => catalog }, declined)
      expect(await cached.call('list_test_cases', { refresh: true })).toContain('- c1 · Login › signs in')
      const none = await agentWith({ list, listed: () => null }, declined)
      expect(await none.call('list_test_cases')).toMatch(/^The user declined running the project's code\./)
      expect(list).not.toHaveBeenCalled()
    })
  })
})
