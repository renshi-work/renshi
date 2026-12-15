import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { settingsLink } from '../../../shared/core/settings-links'
import { text } from '../registrar'
import { track } from '../../telemetry'
import { getSettings } from '../../settings'
import { projectIdentities } from '../../../features/browsers/main'
import { bookmarksOf, PRIVATE_BOOKMARKS } from '../../../features/browsers/shared'
import type { SettingsToolsContext } from './context'
import { settingsToolRegistrar, settingsWriter } from './write'

/**
 * `set_bookmark` and `remove_bookmark`: the bookmarks of the Private browsers and of the identities the session's
 * project uses, app-wide. Registered in every session, No project included (only the Private browsers' there).
 */
export function registerBookmarkTools(server: McpServer, ctx: SettingsToolsContext) {
  const tool = settingsToolRegistrar(server)
  const write = settingsWriter(ctx)
  const project = ctx.session.project

  /** Whose bookmarks `browser` names: "private", or an identity this project lets agents use. */
  const bookmarkOwner = (browser: string): { owner: string; label: string; link: string } => {
    const wanted = browser.replace(/\s+/g, ' ').trim().toLowerCase()
    if (wanted === 'private') return { owner: PRIVATE_BOOKMARKS, label: 'Private browsers', link: settingsLink({ kind: 'page', page: 'browser', row: 'private-bookmarks' }) }
    const identity = projectIdentities(getSettings(), project).find((i) => i.agentAccess !== 'never' && i.name.toLowerCase() === wanted)
    if (!identity) throw new Error(`"${browser}" is neither "private" nor a browser identity of this project you may use.`)
    return { owner: identity.identity, label: identity.name, link: settingsLink({ kind: 'page', page: 'browser', row: `identity:${identity.identity}` }) }
  }

  tool(
    'set_bookmark',
    'Add a bookmark to a kind of browser, or change one (found by its current name): a page kept at hand on the bookmarks bar of every browser of that kind, in every project, and in your briefing. Bookmarks belong to a browser identity (its pages, signed in as that role) or to the Private browsers. Give it a short name, its plain address and a description saying what the page is for, since that is what agents read. An app-wide change: the user approves it first.',
    {
      browser: z.string().describe('Whose bookmark: "private" or a browser identity\'s name, as in open_browser'),
      name: z.string().describe('Its name on the bookmarks bar, e.g. "Staging mailbox". To change one, its current name.'),
      url: z.string().optional().describe('The address, e.g. https://mail.example.com/inbox. Required for a new bookmark.'),
      description: z.string().optional().describe('What the page is and when to use it. "" removes it.'),
      new_name: z.string().optional().describe('A new name, when renaming one')
    },
    async ({ browser, name, url, description, new_name }) => {
      const { owner, label, link } = bookmarkOwner(browser)
      const list = bookmarksOf(getSettings(), owner)
      const existing = list.find((b) => b.name.toLowerCase() === name.replace(/\s+/g, ' ').trim().toLowerCase())
      if (!existing && !url) throw new Error(`No bookmark named "${name}" in ${label}. Give its url to add it.`)
      const finalName = (new_name ?? name).replace(/\s+/g, ' ').trim()
      const change = existing ? `Change the bookmark "${existing.name}" of ${label} (every project)` : `Add the bookmark "${finalName}" to ${label} (every project)`
      const detail = [`Name: ${finalName}`, `URL: ${url?.trim() || existing?.url}`, `Description: ${(description ?? existing?.description)?.trim() || '(none)'}`].join('\n')
      await write({
        tool: 'set_bookmark',
        scope: 'app',
        change,
        detail,
        action: { type: 'bookmark.set', owner, bookmark: { id: existing?.id, name: finalName, url, description } }
      })
      if (!existing) track('bookmark_added', { by: 'agent' })
      return text(`${change}. Settings: ${link}`)
    }
  )

  tool(
    'remove_bookmark',
    'Remove a bookmark of a browser identity or of the Private browsers, by its name. An app-wide change: the user approves it first.',
    {
      browser: z.string().describe('Whose bookmark: "private" or a browser identity\'s name'),
      name: z.string().describe("The bookmark's name")
    },
    async ({ browser, name }) => {
      const { owner, label, link } = bookmarkOwner(browser)
      const wanted = name.replace(/\s+/g, ' ').trim().toLowerCase()
      const bookmark = bookmarksOf(getSettings(), owner).find((b) => b.name.toLowerCase() === wanted)
      if (!bookmark) throw new Error(`No bookmark named "${name}" in ${label}.`)
      const change = `Remove the bookmark "${bookmark.name}" (${bookmark.url}) of ${label} (every project)`
      await write({ tool: 'remove_bookmark', scope: 'app', change, action: { type: 'bookmark.remove', owner, id: bookmark.id } })
      return text(`${change}. Settings: ${link}`)
    }
  )
}
