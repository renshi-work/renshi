import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { SystemChecks } from '../shared'
import { startLook } from '../../agents/renderer'
import { gatePasses } from './checks'
import { systemClient } from '@/lib/clients'

// What Renshi needs on this machine (git, one agent connected), checked by the main process.
interface State {
  checks: SystemChecks | null
  checking: boolean
}

let state: State = { checks: null, checking: false }
let running: Promise<void> | null = null
// Asked for while a check ran (a setting may have changed since it started): run once more after it.
let queued: { refresh: boolean; done: Promise<void> } | null = null
const listeners = new Set<() => void>()

function publish(next: Partial<State>) {
  state = { ...state, ...next }
  for (const l of listeners) l()
}

/** Checks again. `refresh` re-reads the PATH and the agents' status (something may have been installed or signed in since). */
export function refreshSystemChecks(refresh = true): Promise<void> {
  if (running) {
    if (queued) {
      queued.refresh ||= refresh
      return queued.done
    }
    const next: { refresh: boolean; done: Promise<void> } = { refresh, done: Promise.resolve() }
    next.done = running.then((): Promise<void> => refreshSystemChecks(next.refresh))
    queued = next
    return next.done
  }
  queued = null
  publish({ checking: true })
  const showAgents = startLook()
  running = systemClient.checks(refresh)
    .then((checks) => {
      publish({ checks })
      showAgents(checks.agents)
    })
    .catch(() => {})
    .finally(() => {
      running = null
      publish({ checking: false })
    })
  return running
}

// Starts at launch, so the answer is in when the splash leaves.
void refreshSystemChecks(false)

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useSystemChecks(): State {
  return useSyncExternalStore(subscribe, () => state)
}

/**
 * The startup gate. While `active` (the main screen, after the splash), it checks again each time
 * it becomes active (back from Settings) and, while something is missing, when the window regains
 * focus (the user installed it in a terminal). `blocked` once a check found something missing,
 * until one finds everything.
 */
export function useSetupGate(active: boolean): State & { blocked: boolean } {
  const current = useSystemChecks()
  const blocked = active && !!current.checks && !gatePasses(current.checks)
  // The launch check is already running when the gate first opens.
  const activated = useRef(false)

  useEffect(() => {
    if (!active) return
    if (activated.current) void refreshSystemChecks()
    activated.current = true
  }, [active])

  useEffect(() => {
    if (!blocked) return
    const onFocus = () => void refreshSystemChecks()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [blocked])

  return { ...current, blocked }
}
