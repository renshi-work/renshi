import { Navigate, type RouteObject } from 'react-router'
import { BatchPage, OutputPage } from './pages/batch'
import { CasesPage } from './pages/cases'
import { CasePage, ResultPage } from './pages/result'
import { ResultsPage } from './pages/results'

// `mcp.tests` in the pages: the tools of mcp/tests.ts, typed from the module.
declare module '@renshi/app-sdk' {
  interface AppMcpServers {
    tests: typeof import('./mcp/tests')
  }
}

/**
 * Testing's pages, by path (`paths.ts`). `/` opens Test cases, which says how to set up tests when there are none; a
 * tab opened again comes back to the side it was left on (Renshi keeps a view's path), and the chat's rows open the
 * deep pages. Renshi's row above has Back / Forward / Reload and the gear: the pages draw none of them.
 */
export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/cases" replace /> },
  { path: '/cases', element: <CasesPage /> },
  { path: '/cases/:test', element: <CasePage /> },
  { path: '/results', element: <ResultsPage /> },
  { path: '/batches/:batch', element: <BatchPage /> },
  { path: '/batches/:batch/output', element: <OutputPage /> },
  { path: '/batches/:batch/:test', element: <ResultPage /> }
]
