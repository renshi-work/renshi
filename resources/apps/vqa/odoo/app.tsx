import { Navigate, type RouteObject } from 'react-router'
import { OdooSettings } from './settings'
import { OdooShell, ViewPage } from './shell'
import { TaskPage } from './task'

/**
 * Odoo's Project module, as an integrator's people need it. Every page is its path (Renshi's row shows it and a view
 * saves it):
 *
 *   /views/mine      a tab: the four defaults (mine, board, deadlines, all) and the user's own (listing.ts has the query)
 *   /tasks/4812      one task (task.tsx); ?comment= outlines a comment, ?todo= a to-do, ?history= a line of History
 *                    (?activity=history opens History): where a notification opens it
 *   /settings        the projects to list, shown by Renshi under Settings → Odoo Project (the manifest's "settings"); also what
 *                    Install opens first (the manifest's "setup")
 *
 * The lists and the task pages are routes under the layout route `OdooShell` (shell.tsx), which shares what they all
 * need (shared.tsx) and draws nothing itself.
 */
export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/views/mine" replace /> },
  { path: '/settings', element: <OdooSettings /> },
  {
    element: <OdooShell />,
    children: [
      { path: '/views/:id', element: <ViewPage /> },
      { path: '/tasks/:id', element: <TaskPage /> }
    ]
  }
]
