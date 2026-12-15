import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { text, toolRegistrar } from '../../../main/tools/registrar'
import type { ChatId } from '../../../shared/core/ids'
import type { SessionFindings } from './session-findings'

/** The page the chat's agent is on, as a bug report takes it. */
export interface FindingsPage {
  /** Its address now. */
  url(): string
  /** A JPEG of the visible page as base64 (the agent's cursor left out). */
  screenshot(): Promise<string>
}

/** What the reporting tools act on: the chat's session's findings, for that chat. */
export interface FindingToolsContext {
  findings: SessionFindings
  chatId: ChatId
  /** The page the chat's agent is on: its current browser's, when it drives one; never opens a browser. */
  page(): FindingsPage | undefined
}

/** record_check / report_bug, which build the exported report. On the `qa` server of every chat with a profile. */
export function registerFindingTools(server: McpServer, { findings, chatId, page }: FindingToolsContext) {
  const tool = toolRegistrar(server)

  tool(
    'record_check',
    'Record the outcome of one verification in the test report. Call once per distinct thing you verified.',
    {
      title: z.string().describe('What was verified, e.g. "Login rejects a wrong password"'),
      status: z.enum(['pass', 'fail', 'blocked']).describe('blocked = could not be tested'),
      details: z.string().optional().describe('Evidence, or why it failed / was blocked')
    },
    async ({ title, status, details }) => {
      findings.add({ type: 'check', title, status, details, url: page()?.url() }, chatId)
      return text(`Recorded check (${status}): ${title}`)
    }
  )

  tool(
    'report_bug',
    'File a defect in the test report. A screenshot of the current page is attached automatically, so call this while the problem is visible.',
    {
      title: z.string().describe('One-line summary of the defect'),
      severity: z
        .enum(['critical', 'high', 'medium', 'low'])
        .describe('critical = data loss/security/app unusable; high = core flow broken; medium = feature misbehaves with a workaround; low = cosmetic'),
      steps: z.array(z.string()).describe('Reproduction steps, in order'),
      expected: z.string(),
      actual: z.string(),
      details: z.string().optional().describe('Console errors, failed requests, suspected cause')
    },
    async ({ title, severity, steps, expected, actual, details }) => {
      const current = page()
      let screenshot: Buffer | undefined
      try {
        if (current) screenshot = Buffer.from(await current.screenshot(), 'base64')
      } catch {
        // A report without a screenshot is still worth keeping.
      }
      findings.add({ type: 'bug', title, severity, steps, expected, actual, details, url: current?.url(), screenshot }, chatId)
      return text(`Filed ${severity} bug: ${title}${!current ? '' : screenshot ? ' (screenshot attached)' : ' (screenshot failed)'}`)
    }
  )
}
