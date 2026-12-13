import { Navigate, Outlet, type RouteObject } from 'react-router'
import { ItemPage } from './item'
import { AdoSettings } from './settings'
import { AdoShell, ViewPage } from './shell'

/**
 * Azure Boards, as a tester needs it. Every page is its path (Renshi's row shows it and a view saves it):
 *
 *   /views/mine        a tab: the four every team needs (assigned to me, sprint, backlog, all) and the user's own (listing.ts has the query)
 *   /items/123         one work item; ?comment= outlines a comment of it
 *   /settings          the projects and teams to list, shown by Renshi under Settings → Azure DevOps (the manifest's "settings")
 */
export const routes: RouteObject[] = [
  {
    // One size for every word of the app; weight and color tell headings, ids and hints apart.
    element: (
      <div className="contents text-sm">
        <Outlet />
      </div>
    ),
    children: [
      { path: '/', element: <Navigate to="/views/mine" replace /> },
      { path: '/settings', element: <AdoSettings /> },
      {
        element: <AdoShell />,
        children: [
          { path: '/views/:id', element: <ViewPage /> },
          { path: '/items/:id', element: <ItemPage /> }
        ]
      }
    ]
  }
]
