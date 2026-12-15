// First: the localStorage keys saved under the app's old name are renamed before any module reads one.
import './lib/storage-rename'
import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { TooltipProvider } from '@renshi/design/components/tooltip'
import { trackInputModality } from '@/lib/input-modality'
import { clearRetiredPrefs } from '@/lib/prefs'
import { App } from './screens/App'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { loadFeedbackWidget } from '../../features/dev-feedback/renderer'
import { notificationsApps } from '../../features/apps/renderer'
import { configureNotificationsApps } from '../../features/notifications/renderer'
import './styles/globals.css'
import { ignore } from '@/lib/report'
import { systemClient } from '@/lib/clients'
import type * as SentryRenderer from '@sentry/electron/renderer'

// The UI feedback widget of `pnpm dev` (features/dev-feedback). The constant
// condition drops the import, and the widget's chunk, from production builds.
const FeedbackWidget = import.meta.env.DEV ? lazy(loadFeedbackWidget) : null

trackInputModality()
clearRetiredPrefs()

// Features that need another's parts get them here, so neither imports the other this way round: the Notifications
// screen gets the apps' logos and pages.
configureNotificationsApps(notificationsApps)

// Release builds made with a Sentry DSN: renderer errors go to Sentry through the main
// process (main/telemetry/index.ts decides, and honours Settings → Share anonymous usage data).
let sentry: typeof SentryRenderer | undefined
if (!import.meta.env.DEV && import.meta.env.VITE_SENTRY_DSN) {
  void import('@sentry/electron/renderer')
    .then((loaded) => {
      loaded.init()
      sentry = loaded
    })
    .catch(ignore)
}

/** A window error, kept in main's app log (Send feedback's "Recent errors"; never sent by itself). */
function logError(error: unknown, extra?: string) {
  const text = error instanceof Error ? error.stack || `${error.name}: ${error.message}` : String(error)
  systemClient.logError(extra ? `${text}\n${extra}` : text)
}
window.addEventListener('error', (e) => logError(e.error ?? e.message))
window.addEventListener('unhandledrejection', (e) => logError(e.reason))

createRoot(document.getElementById('root')!, {
  // What an `ErrorBoundary` caught (a tab, a file, the window) is reported as an uncaught error would be: React 19
  // only logs it to the console, which Sentry does not read.
  onCaughtError(error, info) {
    console.error(error, info.componentStack)
    logError(error, info.componentStack)
    sentry?.captureException(error, { contexts: { react: { componentStack: info.componentStack } } })
  }
}).render(
  <StrictMode>
    <TooltipProvider>
      <ErrorBoundary title="Renshi ran into a problem" action={{ label: 'Reload', run: () => window.location.reload() }} className="h-screen">
        <App />
      </ErrorBoundary>
      {FeedbackWidget && (
        <Suspense fallback={null}>
          <FeedbackWidget />
        </Suspense>
      )}
    </TooltipProvider>
  </StrictMode>
)
