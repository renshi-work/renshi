import { Navigate, useParams, type RouteObject } from 'react-router'
import { agentRoutes } from './agent/routes'
import { NothingOpen, ConversationPage } from './conversation'
import { MailSettings } from './settings'
import { MailShell } from './shell'
import { BOXES, type Box } from './types'

/**
 * Mail. Every page is its path (Renshi's row shows it, a view saves it):
 *
 *   /inbox, /starred, /drafts, /sent, /archive, /spam, /trash    a box's conversations (`?tab=unread`, `?q=`, `?all=1`)
 *   /folder/<path>                                               a folder of the user's, its server path encoded
 *   /<box>/<thread>, /folder/<path>/<thread>                    a conversation opened there
 *   /settings                                                    the name shown, the signature, images, the servers
 *   /agent/list, /agent/review, /agent/action, /set/<id>         the agent's pages in the chat, Open in Mail (`agent/routes.tsx`)
 *
 * Renshi's row has Back / Forward / Reload: the pages draw no back arrow and no refresh button.
 */
export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/inbox" replace /> },
  { path: '/settings', element: <MailSettings /> },
  // ---- Mail, next M4: the agent's pages in the chat and Open in Mail (agent/routes.tsx)
  ...agentRoutes,
  // ---- end M4
  {
    path: '/folder/:folder',
    element: <MailShell />,
    children: [
      { index: true, element: <NothingOpen /> },
      { path: ':thread', element: <ConversationPage /> }
    ]
  },
  {
    path: '/:box',
    element: <BoxOnly />,
    children: [
      { index: true, element: <NothingOpen /> },
      { path: ':thread', element: <ConversationPage /> }
    ]
  }
]

/** A box Mail knows, else no such page. */
function BoxOnly() {
  const { box } = useParams()
  if (!BOXES.includes(box as Box)) throw new Response(null, { status: 404 })
  return <MailShell />
}
