import { useEffect, useState, useSyncExternalStore } from 'react'
import type { ProviderStatus } from '../shared'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { systemClient } from '@/lib/clients'
import { report } from '@/lib/report'

// Agent CLI status (installed, signed in), checked by the main process.
let current: ProviderStatus[] = []
const listeners = new Set<() => void>()

let asked = 0
let shown = 0

/**
 * A look at the agents starts now; its answer is given to the function returned (the startup checks fetch the statuses
 * too). A look takes seconds and several run at once: one that answers after a later one is dropped, as it may be from
 * before an update or a changed path.
 */
export function startLook(): (statuses: ProviderStatus[]) => void {
  const look = ++asked
  return (statuses) => {
    if (look < shown) return
    shown = look
    current = statuses
    for (const l of listeners) l()
  }
}

/** Checks the agent CLIs again. */
export async function refreshProviders(): Promise<void> {
  const show = startLook()
  show(await systemClient.providers())
}

void refreshProviders()
// Main looked again by itself: a chat's agent could not start.
systemClient.on('providers', ({ providers }) => startLook()(providers))

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useProviders(): ProviderStatus[] {
  return useSyncExternalStore(subscribe, () => current)
}

/**
 * For an agent the user fixes outside Renshi (an update or sign-in in a terminal): checks the agents again, also each
 * time the window gets the focus back while `waiting`.
 */
export function useCheckAgain(waiting: boolean): { checking: boolean; checkAgain: () => void } {
  const [checking, setChecking] = useState(false)
  const checkAgain = useStableCallback(() => {
    if (checking) return
    setChecking(true)
    report(refreshProviders().finally(() => setChecking(false)), 'Could not check the agents')
  })
  useEffect(() => {
    if (!waiting) return
    window.addEventListener('focus', checkAgain)
    return () => window.removeEventListener('focus', checkAgain)
  }, [waiting, checkAgain])
  return { checking, checkAgain }
}
