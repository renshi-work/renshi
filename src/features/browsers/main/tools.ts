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
    'Open a browser for yourself and make it current: your browser tools act on it from the next call. "private" is blank and keeps nothing (tests, sign-up and sign-in flows); an identity\'s name opens one with its kept sign-ins (exploring as that signed-in user).',
    {
      kind: z.string().describe('"private", or an identity\'s name from list_browsers, e.g. "Admin"'),
      url: z.string().optional().describe("Where it opens; the session's start URL by default"),
      name: z.string().optional().describe('A short name saying what it is for, shown to the user, e.g. "Checkout" or "Refund flow"')
    },
    async ({ kind, url, name }) => text(browsers.open(kind, url, name))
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

  tool(
    'ask_user_to_sign_in',
    'At a sign-in page you cannot pass with the project\'s variables, hand your current browser to the user: they take it back, sign in (their password manager is there for them, never for you) and give it back. It returns at once: end your turn then with one short sentence saying what to sign in to and why. Their next message says "Signed in … Go on." and the browser is yours again. Never type the user\'s own passwords.',
    {
      site: z.string().optional().describe('The site to sign in to, e.g. "github.com"; the current page\'s by default'),
      why: z.string().describe('What you were doing that needs the sign-in, in a few words')
    },
    async ({ site }) => text(browsers.askSignIn(site))
  )

  tool(
    'request_browser_extension',
    "Ask the user to add a Chrome extension from the Chrome Web Store to one of the project's identities, or to let you use one already there (extensions are hidden in the browsers you control unless the user lets agents use them). Only the user answers, in a card in this chat; the call waits for the answer. Ask only when the user's request needs the extension, never just to get past a sign-in (call ask_user_to_sign_in).",
    {
      identity: z.string().describe("The identity's name, from list_browsers, e.g. \"Work\""),
      extension: z.string().describe('Its Chrome Web Store link (chromewebstore.google.com/detail/…) or its 32-letter id'),
      agents: z.boolean().optional().describe('To add one: you would use it too (else it is for the user only)'),
      why: z.string().describe('Why the task needs it, in one sentence: say it in your message too, before you call')
    },
    async ({ identity, extension, agents }) => text(await browsers.requestExtension({ identity, extension, agents }, signal))
  )
}
