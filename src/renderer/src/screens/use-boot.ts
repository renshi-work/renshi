import { useEffect, useState } from 'react'
import type { Settings } from '../../../shared/app-settings'
import { openNotifications, notificationsClient } from '../../../features/notifications/renderer'
import { projectsLoaded } from '@/hooks/use-projects'
import { settingsLoaded } from '@/hooks/use-settings'
import { projectsClient, settingsClient } from '@/lib/clients'
import { sessionsLoaded } from '@/store/sessions/store'
import type { Screen } from './use-app-screen'
import { report } from '@/lib/report'

// After the splash's intro has played (and the data is in), it holds this long before fading.
const SPLASH_HOLD_MS = 250
// Leave anyway if the intro never reports its end.
const SPLASH_MAX_MS = 4000

/**
 * What the launch shows first. First launch (no project, onboarding never finished): the onboarding. Users who already
 * have a project never see it (they are marked onboarded), but anyone whose name was never asked (onboarded before it
 * was) gets that one step. Otherwise nothing: the home screen stays.
 */
export function bootScreen(saved: Pick<Settings, 'onboarded' | 'userName'>, projects: number): { screen: Screen | null; markOnboarded: boolean } {
  if (!saved.onboarded && !projects) return { screen: { kind: 'onboarding', initial: saved.userName ? { step: 'computer' } : { step: 'name' } }, markOnboarded: false }
  const markOnboarded = !saved.onboarded
  if (!saved.userName) return { screen: { kind: 'onboarding', initial: { step: 'name', only: true } }, markOnboarded }
  return { screen: null, markOnboarded }
}

/**
 * The launch: waits for sessions, settings and projects, then shows what `bootScreen` decides (or Notifications when
 * its banner was clicked while the window was closed) through `show`. `phase`: 'loading' shows the splash, 'leaving'
 * fades it out (once its intro ended and the data is in), 'done' unmounts it.
 */
export function useBoot(show: (screen: Screen) => void) {
  const [phase, setPhase] = useState<'loading' | 'leaving' | 'done'>('loading')
  const [dataIn, setDataIn] = useState(false)
  const [introDone, setIntroDone] = useState(false)
  // Called once, at mount: `show` is App's setter.
  const [initialShow] = useState(() => show)

  useEffect(() => {
    const boot = Promise.all([sessionsLoaded(), settingsLoaded(), projectsLoaded()])
      .then(async () => {
        const [saved, added] = await Promise.all([settingsClient.get(), projectsClient.list()])
        const { screen, markOnboarded } = bootScreen(saved, added.length)
        if (markOnboarded) await settingsClient.apply({ type: 'onboarded' })
        if (screen) return initialShow(screen)
        // Its banner was clicked while the window was closed.
        const notification = await notificationsClient.toOpen()
        if (notification) {
          openNotifications(notification)
          initialShow({ kind: 'notifications' })
        }
      })
      .finally(() => setDataIn(true))
    // The splash lifts anyway; what failed is said rather than lost.
    report(boot, 'Could not finish loading Renshi')
    const timer = setTimeout(() => setIntroDone(true), SPLASH_MAX_MS)
    return () => clearTimeout(timer)
  }, [initialShow])

  useEffect(() => {
    if (phase !== 'loading' || !dataIn || !introDone) return
    const timer = setTimeout(() => setPhase('leaving'), SPLASH_HOLD_MS)
    return () => clearTimeout(timer)
  }, [phase, dataIn, introDone])

  return { phase, introEnded: () => setIntroDone(true), gone: () => setPhase('done') }
}
