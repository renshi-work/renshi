import { Navigate, type RouteObject } from 'react-router'
import { IssuePage } from './detail'
import { IssueList } from './list'
import { LinearSettings } from './settings'
import { LinearShell } from './shell'
import { UpdatePage } from './update'

/**
 * Linear, as in Linear. Every page is its path (Renshi's row shows it and a view saves it):
 *
 *   /issues          the list; its tab, grouping, ordering, filters and search are the query (listing.tsx)
 *   /issues/ENG-123  one issue; ?comment= or ?activity= marks a line of it (inbox.ts)
 *   /updates/<id>    a project update
 *   /settings        the teams to list, shown by Renshi under Settings → Linear (the manifest's "settings")
 *
 * Renshi's row above has Back / Forward / Reload: the pages draw no back arrow and no refresh button.
 */
export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/issues" replace /> },
  { path: '/settings', element: <LinearSettings /> },
  { path: '/updates/:id', element: <UpdatePage /> },
  {
    path: '/issues',
    element: <LinearShell />,
    children: [
      { index: true, element: <IssueList /> },
      { path: ':key', element: <IssuePage /> }
    ]
  }
]
