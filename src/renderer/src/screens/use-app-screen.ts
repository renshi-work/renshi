import { useCallback, useRef, useState } from 'react'
import type { ChatId } from '../../../shared/core/ids'
import type { SessionMeta } from '../../../shared/core/sessions'
import type { AppOpenedFrom } from '../../../features/apps/renderer'
import type { OnboardingStep } from '../../../features/onboarding/renderer'
import { sessionChannel } from '@/commands/session-channel'
import { sessionsClient } from '@/lib/clients'
import { showError } from '@/lib/report'
import { settingsPage, type SettingsPageId } from '@/settings/page-ids'
import { unsent } from '@/sessions/unsent'
import { closeSession, openSession } from '@/store/sessions/store'
import type { NewSessionState } from './NewSession'

/** What the main area shows. */
export type Screen =
  | { kind: 'session' }
  /** A view placed in the sidebar, full screen. */
  | { kind: 'app-view'; installation: string; view: string }
  | { kind: 'notifications' }
  | { kind: 'routines' }
  /** An installation full screen at its home, no view (just installed, or Open in All apps). */
  /** `from`: opened from there, which its app bar goes back to. */
  | { kind: 'app'; installation: string; path?: string; from?: AppOpenedFrom }
  | ({ kind: 'new' } & NewSessionState)
  | {
      kind: 'settings'
      page: SettingsPageId
      target?: { id: string; nonce: number }
      fromSession?: boolean
      /** Opened from one of these screens: Back returns there. */
      backTo?: 'notifications' | 'routines'
    }
  | { kind: 'onboarding'; initial: OnboardingStep }

/** The screen after leaving `now` for `next`: Settings remembers that it was opened from Notifications or Routines. */
export function nextScreen(now: Screen, next: Screen): Screen {
  if (next.kind !== 'settings') return next
  if (now.kind === 'notifications' || now.kind === 'routines') return { ...next, backTo: now.kind }
  return { ...next, backTo: now.kind === 'settings' ? now.backTo : undefined }
}

/**
 * The screen on display and the session on it: opening a session, leaving it for another screen, Settings' way back.
 * `cancel` drops a session start in progress (sessions/start.ts) whenever the user goes elsewhere.
 */
export function useAppScreen({ sessions, cancel }: { sessions: SessionMeta[]; cancel: () => void }) {
  const [screen, setScreen] = useState<Screen>({ kind: 'new', state: 'idle' })
  const [activeId, setActiveId] = useState<string | null>(null)
  // Mirrors activeId for the event subscription and the async handlers, which outlive any render.
  const activeRef = useRef<string | null>(null)
  // The session to return to when leaving settings.
  const lastSessionRef = useRef<string | null>(null)

  /** Leaves the current session for a screen without a browser. */
  const leaveSession = useCallback(
    (next: Screen) => {
      cancel()
      setScreen((now) => nextScreen(now, next))
      if (activeRef.current) sessionChannel.leave(activeRef.current)
      setActiveId(null)
      activeRef.current = null
      closeSession()
    },
    [cancel]
  )

  const showHome = useCallback(() => leaveSession({ kind: 'new', state: 'idle' }), [leaveSession])
  /**
   * Puts a session on screen. One that cannot be opened (deleted meanwhile, main failing) says why in a toast and
   * leaves for the home screen; never rejects.
   */
  const open = useCallback(
    async (id: string, chatId?: ChatId) => {
      cancel()
      // What was held for the session left is dropped (commands/session-channel.ts).
      if (activeRef.current && activeRef.current !== id) sessionChannel.leave(activeRef.current)
      setScreen({ kind: 'session' })
      setActiveId(id)
      activeRef.current = id
      lastSessionRef.current = id
      try {
        await openSession(id, chatId)
      } catch (err) {
        // Only while it is still the one on screen (openSession drops a failure of one already left).
        if (activeRef.current !== id) return
        if (lastSessionRef.current === id) lastSessionRef.current = null
        showError('Could not open the session', err)
        showHome()
      }
    },
    [cancel, showHome]
  )

  const showNotifications = useCallback(() => leaveSession({ kind: 'notifications' }), [leaveSession])
  const showRoutines = useCallback(() => leaveSession({ kind: 'routines' }), [leaveSession])
  const showAppView = useCallback((installation: string, view: string) => leaveSession({ kind: 'app-view', installation, view }), [leaveSession])
  const showApp = useCallback(
    (installation: string, path?: string, from?: AppOpenedFrom) => leaveSession({ kind: 'app', installation, path, from }),
    [leaveSession]
  )
  const showSettings = useCallback(
    (page: SettingsPageId = 'general', target?: string, fromSession = false) =>
      // A page id that moved (Downloads is in Browser now) lands on its new page.
      leaveSession({
        kind: 'settings',
        page: settingsPage(page) ?? 'general',
        target: target ? { id: target, nonce: Date.now() } : undefined,
        fromSession
      }),
    [leaveSession]
  )
  const backTo = screen.kind === 'settings' ? screen.backTo : undefined
  /** Back to the session (or the new session page) settings were opened from, or to Notifications or Routines. */
  const closeSettings = useCallback(() => {
    if (backTo) return backTo === 'routines' ? showRoutines() : showNotifications()
    const last = lastSessionRef.current
    if (last && (sessions.some((s) => s.id === last) || unsent.has(last))) void open(last)
    else showHome()
  }, [backTo, showNotifications, showRoutines, sessions, open, showHome])

  /** Leaves Settings for the session they were opened from (else the one shown last): its id, or null when there is none. */
  const leaveForSession = useCallback((): string | null => {
    const last = lastSessionRef.current
    if (!last || !sessions.some((s) => s.id === last)) return null
    void open(last)
    return last
  }, [sessions, open])

  /** Deletes a session, leaving it first when it is on screen. */
  const remove = useCallback(
    async (id: string) => {
      if (activeRef.current === id) showHome()
      if (lastSessionRef.current === id) lastSessionRef.current = null
      await sessionsClient.delete(id)
    },
    [showHome]
  )

  /** A session deleted under the user (by main): forgotten, and true when it was the one on screen. */
  const forget = useCallback((id: string) => {
    if (lastSessionRef.current === id) lastSessionRef.current = null
    return activeRef.current === id
  }, [])

  return {
    screen,
    setScreen,
    activeId,
    /** The session on screen, read at call time (handlers that outlive a render). */
    active: () => activeRef.current,
    open,
    leaveSession,
    showHome,
    showNotifications,
    showRoutines,
    showAppView,
    showApp,
    showSettings,
    closeSettings,
    leaveForSession,
    remove,
    forget
  }
}
