import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { text, toolRegistrar } from '../../../main/tools/registrar'
import { untrusted } from '../../../shared/core/untrusted'
import { appPageIdentity, appPageUrl, hasDotStep, matchAppLink, matchAppPath, type AppInstallation, type AppManifest, type AppPageMatch, type AppPageRequest, type ShownAppPage } from '../shared'
import { MAX_PAGE_NAME, MAX_PAGE_PATH, MAX_PAGES } from './briefing'
import { withUntrustedRule } from './check-report'
import { appsHost } from './host'
import { holderManifest, installation, installationLabel, installationNamed } from './keys/holders'
import { shownPage } from './shown-page'

/** What the tools on the installed apps' pages need from the chat that calls them. */
export interface AppPageToolsContext {
  sessionId: string
}

/**
 * The installed apps' pages in the session's workspace: `open_app_page` and `current_app_page`, on the `settings` server
 * of every chat with a profile. They change nothing in the app and ask nothing. (`registerAppTools`: building apps.)
 */
export function registerAppPageTools(server: McpServer, { sessionId }: AppPageToolsContext) {
  const tool = toolRegistrar(server)

  tool(
    'open_app_page',
    "Show the user pages of an app they installed in Renshi (an issue, a work item, a list), each in a tab of this session's workspace, beside the chat. Only when the user asks to see, open or show something: after you create or change an item, give its link in your answer instead (a click on it opens it in the app). It changes nothing in the app and asks nothing; to change data, use the app's connector.",
    {
      app: z.string().describe("The app's name, as installed"),
      pages: z
        .array(z.string().min(1).max(MAX_ADDRESS))
        .min(1)
        .max(10)
        .describe("The pages to open, the first one shown: each the item's web address, or a path of the app such as /issues/ENG-12")
    },
    async ({ app, pages }) => {
      const found = installationNamed(app)
      const manifest = holderManifest(found.id)
      if (!manifest) throw new Error(`The files of ${installationLabel(found)} cannot be read: the user can install it again.`)
      const opened = new Map<string, AppPageRequest>()
      const problems: string[] = []
      for (const given of pages) {
        const page = pageRequest(found, manifest, given.trim())
        if (typeof page === 'string') problems.push(page)
        else {
          // The same item by its address and by its path: one tab.
          const item = appPageIdentity(manifest.pages, page.path)
          if (!opened.has(item)) opened.set(item, page)
        }
      }
      if (problems.length) throw new Error([...problems, pageForms(found, manifest), ...(pages.length > problems.length ? ['Nothing was opened.'] : [])].join('\n'))
      const requests = [...opened.values()]
      appsHost().openPages({ sessionId, pages: requests })
      const one = requests.length === 1
      return text(
        `Opened in ${found.name}, ${one ? 'in' : 'each in'} a tab of the session's workspace: ${requests.map((page) => page.path).join(', ')}. If the user has the workspace hidden, ${one ? 'it waits' : 'they wait'} there.`
      )
    }
  )

  tool(
    'current_app_page',
    'What the user means by "this one", "this ticket", "these" or "the one I have open": the page of an installed app on screen in this session\'s workspace, with its app, item, path, web address, title, and what it shows now (one thing open, a selection, a search).',
    {},
    async () => {
      const shown = shownPage(sessionId)
      const found = shown && installation(shown.installationId)
      if (!shown || !found) return text('No app page is on screen.')
      const pages = holderManifest(found.id)?.pages
      const match = matchAppPath(pages, shown.path)
      const url = shown.url ?? appPageUrl(pages, shown.path, found.keyValues)
      // The service's words, or made of them (a path, an address): data for the agent.
      const content = [
        ...Object.entries(match?.params ?? {}).map(([name, value]) => `${name}: ${short(value, 200)}`),
        `Path: ${short(shown.path, MAX_ADDRESS)}`,
        ...(url ? [`Web address: ${short(url, MAX_ADDRESS)}`] : []),
        ...(shown.title ? [`Title: ${short(shown.title, 200)}`] : []),
        ...(shown.screen ? [`On screen: ${screenLine(shown.screen)}`] : [])
      ].join('\n')
      const head = `On screen in this session's workspace: ${installationLabel(found)}${match ? `, its page "${short(match.page.name, 40)}"` : ''}.`
      return text(withUntrustedRule([head, untrusted(found.name, content)]).join('\n'))
    }
  )
}

/** What the page says it shows (SDK 1.6), on one line: "a search, Search in Inbox, 248, query from:acme invoice, in Inbox". */
function screenLine({ kind, label, count, query, scope }: NonNullable<ShownAppPage['screen']>): string {
  const what = { item: 'one thing open', selection: 'a selection', search: 'a search' }[kind]
  return [what, short(label, 200), ...(count !== undefined ? [`${count}`] : []), ...(query ? [`query ${short(query, 500)}`] : []), ...(scope ? [`in ${short(scope, 200)}`] : [])].join(', ')
}

/** The longest address or path taken or told, in characters. */
const MAX_ADDRESS = 2_000

/** On one line, cut at `max` characters. */
function short(value: string, max: number): string {
  const line = value.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max)}…` : line
}

/** The page the agent named, by the item's web address or an app's path; or what is wrong with it. */
function pageRequest(found: AppInstallation, { pages }: AppManifest, given: string): AppPageRequest | string {
  const installationId = found.id
  if (/^https?:\/\//i.test(given)) {
    const match = matchAppLink(pages, given, found.keyValues)
    return match ? { installationId, path: match.path, url: given, name: tabName(match) } : `${found.name} has no page for ${given}.`
  }
  const problem = pathProblem(given)
  if (problem) return `"${given}" is not a path of the app: ${problem}.`
  const match = matchAppPath(pages, given)
  const url = appPageUrl(pages, given, found.keyValues)
  return { installationId, path: given, ...(url && { url }), ...(match && { name: tabName(match) }) }
}

/** What the tab is called until the page says: "Issue ENG-12". */
const tabName = ({ page, params }: AppPageMatch) => short([page.name, ...Object.values(params)].join(' '), 80)

/** Why `path` is not a plain path of an app, or undefined. */
function pathProblem(path: string): string | undefined {
  if (!path.startsWith('/')) return 'give a web address (https://…) or a path that starts with /'
  const segments = path.split(/[?#]/)[0].split('/').slice(1)
  if (/[\\\p{Cc}]/u.test(path) || segments.slice(0, -1).includes('')) return 'no // nor \\, nor control characters'
  if (hasDotStep(path)) return 'no . nor .. step'
  // The app puts a path's values in its requests, where main fills `{{NAME}}` with a key: never one, however encoded.
  if (path.replace(/%(?:25)*7b/gi, '{').includes('{{')) return 'no {{'
  return undefined
}

/** How this installation's pages are named, for the agent to try again: their path, their address (its own site filled in). */
function pageForms(found: AppInstallation, { pages }: AppManifest): string {
  if (!pages?.length) return `${found.name} does not say which web addresses are its items': give a path of the app.`
  const filled = (url: string) => url.replace(/\{\{(\w+)\}\}/g, (placeholder, name: string) => found.keyValues?.[name] ?? placeholder)
  // An app someone shared wrote them, and the agent reads this as Renshi's words: no more of them than the briefing tells.
  const forms = pages.slice(0, MAX_PAGES).map((page) => {
    const ways = [page.path, ...(page.url === undefined ? [] : [page.url].flat().map(filled))].slice(0, 4)
    return `${short(page.name, MAX_PAGE_NAME)}: ${ways.map((way) => short(way, MAX_PAGE_PATH)).join(' or ')}`
  })
  return `Its pages: ${forms.join('; ')}. Any other path of the app works too.`
}
