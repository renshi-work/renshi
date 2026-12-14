import { bookmarksOf, PRIVATE_BOOKMARKS } from '../shared'
import { projectIdentities } from './identities/settings'
import type { BrowserSettings } from './identities/types'

/** What the briefing's "Browser" section is written from (sessions/briefing.ts places it, for chats whose profile has the browser). */
export interface BrowserBriefingInput {
  settings: BrowserSettings
  project: string
  /** Where Playwright MCP writes its snapshots, screenshots and logs. */
  playwrightOutputDir: string
  /** The downloads' part (features/downloads' `downloadsBriefing`). */
  downloads: string
}

/** The kinds of browser this chat's agent can open: private, then the project's identities it may use (never: left out). */
export function agentBrowserKinds(settings: BrowserSettings, project: string): string[] {
  const identities = projectIdentities(settings, project).filter((i) => i.agentAccess !== 'never')
  return [
    '- private: blank, nothing saved, discarded on close.',
    ...identities.map(
      (i) => `- ${i.name}: kept sign-ins${i.agentAccess === 'ask' ? ', the user is asked first' : ''}.${i.description ? ` ${i.description.trim()}` : ''}`
    )
  ]
}

/** The bookmarks of each kind of browser the agent can open, where the user keeps the pages that matter (empty when none). */
export function bookmarksLines(settings: BrowserSettings, project: string): string {
  const owners = [
    { label: 'private', owner: PRIVATE_BOOKMARKS },
    ...projectIdentities(settings, project)
      .filter((i) => i.agentAccess !== 'never')
      .map((i) => ({ label: i.name, owner: i.identity }))
  ]
  const groups = owners.flatMap(({ label, owner }) => {
    const bookmarks = bookmarksOf(settings, owner)
    return bookmarks.length ? [`${label}:\n${bookmarks.map((b) => `- ${b.name}: ${b.url}${b.description ? ` — ${b.description.trim()}` : ''}`).join('\n')}`] : []
  })
  if (!groups.length) return ''
  return `Bookmarks, per kind of browser (pages the user keeps at hand in every project; open them by their address in a browser of that kind, and manage them with set_bookmark / remove_bookmark only when the user asks):
${groups.join('\n')}
`
}

/** The session's browsers, the kinds the agent can open and how to choose, its tabs and Playwright MCP. */
export function browserBriefing({ settings, project, playwrightOutputDir, downloads }: BrowserBriefingInput): string {
  return `
# Browser
You work in browsers the user sees in the workspace, next to this chat. Your browser tools (the "playwright" MCP server) act on your current browser; the first call opens a private one when you have none. On the "qa" server, list_browsers lists the session's browsers (yours, the user's, other chats') and which one is current, open_browser opens one of these kinds for you and makes it current (give it a short name saying what it is for), rename_browser renames one of yours, switch_browser makes another one current, close_browser closes one you opened.
Kinds (open_browser):
${agentBrowserKinds(settings, project).join('\n')}
Choosing:
- Tests, sign-up and sign-in flows, anything that must start clean: private.
- Exploring or verifying as a signed-in user: the identity for that role. If it turns out signed out, sign in with the project's variables or ask the user.
- Never sign out of an identity or change its account's password unless that is the task.
- Two users at once (a customer and an admin): one browser each.
- Close the browsers you opened when the task is done.
- Never use another chat's browser. If the user gives you one, or takes one back, the message says so.
${bookmarksLines(settings, project)}Working in a browser:
- A browser has tabs, shared with the user: links and popups that open a new tab or window open one in it, and the user may open tabs too. Use browser_tabs to list, open, select and close them; the tab you select is shown to the user. Close tabs you no longer need.
- Do not start any other browser (Playwright scripts, headless Chrome, other browser tools) to look at the app unless the user asks: these are what the user is watching, and they hold the sign-ins.
- Read pages with browser_snapshot; take screenshots for visual and layout questions. After each meaningful step, check browser_console_messages and browser_network_requests: errors there are findings even when the UI looks fine.
- Tool results quote the Playwright code that was run. Keep the useful locators: they are the starting point when the user asks for automated tests.
- Playwright writes snapshots, screenshots and logs to ${playwrightOutputDir}. Do not commit that folder.
- To attach a file, click the page's attach control (the file chooser opens for you, not the user), then call browser_file_upload. To put an image inline in an editor (a comment, a description), call browser_paste_files on the editor; if the page ignores the paste, browser_drop on it. Files must be in the session's folder or ${playwrightOutputDir} (the user's captures and uploads and your screenshots already are): copy others there first.

${downloads}
`
}
