import { Navigate, useLocation, useParams, type RouteObject } from 'react-router'
import { useData } from '@renshi/app'
import { agentRoutes } from './agent/routes'
import { NothingOpen, ConversationPage } from './conversation'
import { MailSettings } from './settings'
import { MailboxSettings } from './settings-mailbox'
import { foldersOf, MailShell, useMailboxes } from './shell'
import { BOXES, placePath, type Box } from './types'

/**
 * Mail. Every page is its path (Renshi's row shows it, a view saves it):
 *
 *   /inbox, /starred, /drafts, /sent, /archive, /spam, /trash    a box's conversations, of every mailbox (`?tab=unread`,
 *                                                                `?q=`, `?all=1`); /inbox is All inboxes
 *   /m/<account>/<box>, /m/<account>/folder/<path>               one mailbox's box, or folder (its server path encoded)
 *   /folder/<path>                                               v1's folder: the first mailbox that has it
 *   …/<thread>                                                   a conversation opened there
 *   /settings                                                    the mailboxes, and what applies to all (images, Undo send)
 *   /settings/m/<account>                                        a mailbox: its names, colour, signatures, servers, Remove
 *   /agent/list, /agent/review, /agent/action, /set/<id>         the agent's pages in the chat, Open in Mail (`agent/routes.tsx`)
 *
 * With one mailbox the paths are v1's (no /m/). Renshi's row has Back / Forward / Reload: the pages draw no back arrow
 * and no refresh button.
 */
const conversations = [
  { index: true, element: <NothingOpen /> },
  { path: ':thread', element: <ConversationPage /> }
]

export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/inbox" replace /> },
  { path: '/settings', element: <MailSettings /> },
  { path: '/settings/m/:account', element: <MailboxSettings /> },
  // ---- M4: the agent's pages in the chat and Open in Mail (agent/routes.tsx)
  ...agentRoutes,
  { path: '/m/:account/folder/:folder', element: <MailShell />, children: conversations },
  { path: '/m/:account/:box', element: <BoxOnly />, children: conversations },
  { path: '/folder/:folder', element: <V1Folder />, children: conversations },
  { path: '/:box', element: <BoxOnly />, children: conversations }
]

/** A box Mail knows, else no such page. */
function BoxOnly() {
  const { box } = useParams()
  if (!BOXES.includes(box as Box)) throw new Response(null, { status: 404 })
  return <MailShell />
}

/**
 * v1's `/folder/<path>`: as it was with one mailbox; with several, the same page in the first mailbox that has the
 * folder (a saved view, a notification's link still open).
 */
function V1Folder() {
  const { folder, thread } = useParams()
  const location = useLocation()
  const accounts = useMailboxes()
  const several = accounts.length > 1
  const found = useData(
    async () => {
      if (!several || folder == null) return null
      for (const a of accounts) {
        const f = await foldersOf(a.id).catch(() => undefined)
        if (f?.own.some((x) => x.path === folder)) return a.id
      }
      return accounts[0]?.id ?? null
    },
    [several, folder, accounts.map((a) => a.id).join(',')]
  )
  if (!several || folder == null) return <MailShell />
  if (found.data === undefined && !found.error) return null
  if (!found.data) return <MailShell />
  const path = placePath({ folder, account: found.data }) + (thread ? `/${thread}` : '')
  return <Navigate to={`${path}${location.search}`} replace />
}
