import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { text, toolRegistrar } from '../../../main/tools/registrar'
import type { ChatId } from '../../../shared/core/ids'
import { batchResult, testCatalogMarkdown } from './agent-text'
import { findTestCases } from './catalog'
import type { SessionTests } from './session-tests'

/** What the test tools act on: the chat's session's tests, for that chat. */
export interface TestToolsContext {
  tests: SessionTests
  chatId: ChatId
  /** Aborted when the agent's call is. */
  signal: AbortSignal
  /**
   * Before Playwright loads the project's code (a listing or a run): the chat asks the user once after its agent
   * changed files, in Ask first and Auto-accept edits (`Chat.approveProjectCode`). False when they deny.
   */
  approveRun(toolName: string, change: string): Promise<boolean>
}

/** What a tool answers when the user denied running the project's code. */
const DECLINED = "The user declined running the project's code. Do not retry; ask them to run it from Test Results."

/**
 * The project's Playwright suite: list it, run part of it as a batch the user sees in Test Results, wait for results.
 * On the `qa` server of a chat whose profile records results.
 */
export function registerTestTools(server: McpServer, { tests, chatId, signal, approveRun }: TestToolsContext) {
  const tool = toolRegistrar(server)
  // At most 240 s per call: HTTP clients (undici's default) give up after 300 s without a response.
  const wait = z.number().int().min(0).max(240)

  tool(
    'list_test_cases',
    "List the project's Playwright test cases with the ids run_tests takes. Filter with a query: every word must appear in the test's describe/title path, file or tags (e.g. \"login\", \"checkout @smoke\").",
    {
      query: z.string().optional().describe('Words to match, e.g. "login" or "@smoke"'),
      refresh: z.boolean().optional().describe('List the tests again, after adding or renaming tests')
    },
    async ({ query, refresh }) => {
      // Listing loads the config and every test file; the last listing is answered without running anything.
      const listed = tests.listed()
      if ((refresh || !listed) && !(await approveRun('mcp__qa__list_test_cases', 'List the test cases again (Playwright loads every test file)'))) {
        if (!listed) return text(DECLINED)
        const answer = testCatalogMarkdown(listed, findTestCases(listed, query), query)
        return text(`The user declined listing the tests again (it runs the project's code): this is the last listing.\n\n${answer}`)
      }
      const catalog = await tests.list(refresh)
      return text(testCatalogMarkdown(catalog, findTestCases(catalog, query), query))
    }
  )

  tool(
    'run_tests',
    "Run test cases of the project's Playwright suite as a test batch: it runs with the session's environment variables and the user follows it live in the Test Results tab. Use it whenever the user asks to run tests. Waits for the results (up to waitSeconds) and returns failures in full with their screenshots and traces. One batch runs at a time per session.",
    {
      caseIds: z.array(z.string()).optional().describe('Ids from list_test_cases'),
      all: z.boolean().optional().describe('Run the whole suite instead of caseIds'),
      waitSeconds: wait.optional().describe('How long to wait for the results, 240 s (the most) by default; 0 returns at once')
    },
    async ({ caseIds = [], all = false, waitSeconds = 240 }) => {
      if (!caseIds.length && !all) throw new Error('Give caseIds (from list_test_cases), or all: true to run the whole suite.')
      const what = all ? 'Run the whole test suite' : `Run ${caseIds.length} test case${caseIds.length === 1 ? '' : 's'}`
      if (!(await approveRun('mcp__qa__run_tests', what))) return text(DECLINED)
      if (caseIds.length) {
        const known = new Set((await tests.list()).tests.map((t) => t.id))
        const unknown = caseIds.filter((id) => !known.has(id))
        if (unknown.length) throw new Error(`Unknown test case ids: ${unknown.join(', ')}. Call list_test_cases (refresh: true if tests changed).`)
      }
      const batch = await tests.run(all ? [] : caseIds, chatId)
      return text(batchResult(await tests.waitForBatch(batch.number, waitSeconds * 1000, signal)))
    }
  )

  tool(
    'wait_for_test_batch',
    'Wait for a test batch to end and return its results (or its progress if it is still running when the wait ends). Also reads the results of an earlier batch.',
    {
      batch: z.number().int().min(1).describe('The batch number, e.g. 3 for "test batch #3"'),
      timeoutSeconds: wait.optional().describe('How long to wait, 240 s (the most) by default')
    },
    async ({ batch, timeoutSeconds = 240 }) => text(batchResult(await tests.waitForBatch(batch, timeoutSeconds * 1000, signal)))
  )
}
