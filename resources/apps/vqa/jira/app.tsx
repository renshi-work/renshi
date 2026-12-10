import { Navigate, type RouteObject } from 'react-router'
import { JiraSettings } from './settings'
import { JiraShell, ViewPage } from './shell'
import { TicketPage } from './ticket'

/**
 * Jira, as a tester needs it. Every page is its path (Renshi's row shows it and a view saves it):
 *
 *   /views/sprint      a tab: the three every team needs (sprint, backlog, all) and the user's own (listing.ts has the query)
 *   /tickets/SHIP-123  one ticket; ?comment= outlines a comment of it
 *   /settings          the spaces to list, shown by Renshi under Settings → Jira (the manifest's "settings")
 */
export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/views/sprint" replace /> },
  { path: '/settings', element: <JiraSettings /> },
  {
    element: <JiraShell />,
    children: [
      { path: '/views/:id', element: <ViewPage /> },
      { path: '/tickets/:key', element: <TicketPage /> }
    ]
  }
]
