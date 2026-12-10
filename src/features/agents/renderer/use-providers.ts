import { useSyncExternalStore } from 'react'
import type { ProviderStatus } from '../shared'
import { systemClient } from '@/lib/clients'

// Agent CLI status (installed, signed in), checked by the main process.
let current: ProviderStatus[] = []
const listeners = new Set<() => void>()

/** Shows statuses checked elsewhere (the startup checks fetch them too). */
export function publishProviders(next: ProviderStatus[]) {
  current = next
  for (const l of listeners) l()
}

/** Checks the agent CLIs again. */
export async function refreshProviders(): Promise<void> {
  publishProviders(await systemClient.providers())
}

void refreshProviders()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useProviders(): ProviderStatus[] {
  return useSyncExternalStore(subscribe, () => current)
}
