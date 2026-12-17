/**
 * What the app shows right now, for the notes of the UI feedback widget: the
 * screen (in place of a URL, which this app does not have), the session, the
 * workspace tab, the sidebar, the window and the theme. `App` and
 * `WorkspacePanel` report their part behind `import.meta.env.DEV`, so
 * production builds drop the calls and this module with them.
 */

export type ReportedScreen = {
  screen?: 'session' | 'new' | 'app' | 'app-view' | 'notifications' | 'routines' | 'settings' | 'onboarding'
  /** The settings page id (settings/page-ids.ts), on the settings screen. */
  settingsPage?: string
  /** The state of the "new session" screen: idle, creating or error. */
  newSession?: string
  session?: { id: string; title?: string; project?: string; branch?: string }
  sidebarOpen?: boolean
  workspaceTab?: string
}

/** The screen a note was written on. */
export type FeedbackScreen = {
  /** Groups the notes in the prompt, and decides where pins show: one key per screen. */
  key: string
  label: string
  /** What stays the same on that screen: session id, project, branch. */
  details?: string
}

let reported: ReportedScreen = {}
const listeners = new Set<() => void>()

export function reportScreen(patch: ReportedScreen): void {
  const next = { ...reported, ...patch }
  if (JSON.stringify(next) === JSON.stringify(reported)) return
  reported = next
  for (const listener of listeners) listener()
}

export function subscribeScreen(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getReportedScreen(): ReportedScreen {
  return reported
}

export function screenOf(info: ReportedScreen): FeedbackScreen {
  switch (info.screen) {
    case 'session': {
      const session = info.session
      if (!session) return { key: 'session', label: 'Session view' }
      const details = [
        `session id ${session.id}`,
        session.project && `project ${session.project}`,
        session.branch && `branch ${session.branch}`
      ].filter(Boolean)
      return {
        key: `session:${session.id}`,
        label: `Session view: "${session.title ?? 'loading'}" (SessionView.tsx)`,
        details: details.join(' · ')
      }
    }
    case 'settings':
      return {
        key: `settings:${info.settingsPage ?? 'general'}`,
        label: `Settings, page "${info.settingsPage ?? 'general'}" (Settings.tsx, settings/)`
      }
    case 'notifications':
      return { key: 'notifications', label: 'Notifications screen (features/notifications)' }
    case 'routines':
      return { key: 'routines', label: 'Routines screen (features/routines)' }
    case 'new':
      return { key: 'new', label: `New session screen, ${info.newSession ?? 'idle'} (NewSession.tsx)` }
    default:
      return { key: 'app', label: 'App' }
  }
}

/** What may differ between notes on one screen, as one line. */
export function contextLine(info: ReportedScreen): string {
  const dark = document.documentElement.classList.contains('dark')
  return [
    info.screen === 'session' && info.workspaceTab && `workspace tab ${info.workspaceTab}`,
    info.sidebarOpen !== undefined && `sidebar ${info.sidebarOpen ? 'open' : 'closed'}`,
    `window ${window.innerWidth}×${window.innerHeight}`,
    `${dark ? 'dark' : 'light'} theme`
  ]
    .filter(Boolean)
    .join(' · ')
}
