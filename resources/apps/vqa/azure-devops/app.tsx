import { Outlet, type RouteObject } from 'react-router'
import { ItemPage } from './item'
import { AdoSettings } from './settings'
import { AdoShell, FirstView, ViewPage } from './shell'

/**
 * Azure Boards, as a tester needs it. Every page is its path (Renshi's row shows it and a view saves it):
 *
 *   /views/my-bugs     a tab, the user's, by its name (listing.ts has the query); ?item=123 shows that work item in
 *                      the side panel, beside the list (panel.tsx)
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
      { path: '/settings', element: <AdoSettings /> },
      {
        element: <AdoShell />,
        children: [
          { path: '/', element: <FirstView /> },
          { path: '/views/:slug', element: <ViewPage /> },
          { path: '/items/:id', element: <ItemPage /> }
        ]
      }
    ]
  }
]
