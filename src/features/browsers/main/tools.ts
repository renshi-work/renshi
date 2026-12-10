import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { text, toolRegistrar } from '../../../main/tools/registrar'
import type { AgentBrowsers } from './agent-browsers'

/** What the browser tools act on: the chat's side of the session's browsers, and the call's signal (an approval it waits on). */
export interface BrowserToolsContext {
  browsers: AgentBrowsers
  signal: AbortSignal
}

/** The session's browsers: which one the agent's browser tools act on, and which it opens. */
export function registerBrowserTools(server: McpServer, { browsers, signal }: BrowserToolsContext) {
  const tool = toolRegistrar(server)

  tool(
    'list_browsers',
    "List the session's browsers (yours, the user's, other chats'), which one your browser tools act on now, and the kinds you can open with open_browser (private, and the project's identities with what each is).",
    {},
    async () => text(browsers.list())
  )

  tool(
    'open_browser',
    'Open a browser for yourself and make it current: your browser tools act on it from the next call. "private" is blank and keeps nothing (tests, sign-up and sign-in flows); an identity\'s name opens one with its kept sign-ins (exploring as that signed-in user). Some identities ask the user first.',
    {
      kind: z.string().describe('"private", or an identity\'s name from list_browsers, e.g. "Admin"'),
      url: z.string().optional().describe("Where it opens; the session's start URL by default"),
      name: z.string().optional().describe('A short name saying what it is for, shown to the user, e.g. "Checkout" or "Refund flow"')
    },
    async ({ kind, url, name }) => text(await browsers.open(kind, url, name, signal))
  )

  tool(
    'rename_browser',
    'Name one of your browsers after what you use it for ("Checkout", "Invoice export"); the user sees the name in the workspace. An empty name removes it.',
    {
      browser: z.string().describe('Its name or id, from list_browsers'),
      name: z.string().describe('The new name, at most 40 characters')
    },
    async ({ browser, name }) => text(browsers.rename(browser, name))
  )

  tool(
    'switch_browser',
    "Make another browser current: your browser tools act on it from the next call (tab numbers are that browser's). One of your own switches at once; one of the user's asks them first; another chat's is never yours.",
    { browser: z.string().describe('Its name or id, from list_browsers') },
    async ({ browser }) => text(await browsers.switch(browser, signal))
  )

  tool(
    'close_browser',
    'Close a browser you opened, when you no longer need it. You cannot close the user\'s or another chat\'s.',
    { browser: z.string().describe('Its name or id, from list_browsers') },
    async ({ browser }) => text(browsers.close(browser))
  )
}
