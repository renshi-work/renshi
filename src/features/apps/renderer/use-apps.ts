import { useEffect, useSyncExternalStore } from 'react'
import type { AppListing, AppManifest, AppRepositoryInfo } from '../shared'
import { useSettings } from '@/hooks/use-settings'
import { appsClient } from './client'

/**
 * The Marketplace's apps and the repositories they are shared from, read once and again when an installation changed
 * or main says so (an update found, under way or done).
 */
let state: { apps: AppListing[] | null; repositories: AppRepositoryInfo[]; updated: string[] } = { apps: null, repositories: [], updated: [] }
const listeners = new Set<() => void>()
let readFor: string | null = null
let reading = 0
/** How long "Updated" shows where an app's update was. */
const UPDATED_MS = 4000

function publish(next: Partial<typeof state>) {
  state = { ...state, ...next }
  for (const listener of listeners) listener()
}

/** The read under way or done last: one that a newer one overtook ends with it. */
let latest: Promise<void> = Promise.resolve()
const read = (): Promise<void> => (latest = readNow())

async function readNow(): Promise<void> {
  const turn = ++reading
  const [apps, repositories] = await Promise.all([appsClient.list(), appsClient.repositories()])
  // A newer read answers for this one.
  if (turn !== reading) return latest
  // Updated from anywhere (the card, the app's page, its own row, the dialog asking for a key).
  const done = apps.filter((a) => {
    const before = state.apps?.find((b) => b.id === a.id)?.update
    return before && !a.update && a.version === before.version
  })
  publish({ apps, repositories, updated: [...state.updated, ...done.map((a) => a.id)] })
  if (done.length) setTimeout(() => publish({ updated: state.updated.filter((id) => !done.some((a) => a.id === id)) }), UPDATED_MS)
}

appsClient.on('changed', () => {
  if (readFor !== null) void read()
})

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

function useAppsState() {
  const settings = useSettings()
  const key = JSON.stringify([settings.apps.map((a) => [a.app, a.updatedAt]), settings.appRepositories])
  useEffect(() => {
    if (readFor === key) return
    readFor = key
    void read()
  }, [key])
  return useSyncExternalStore(subscribe, () => state)
}

/** What an app declares, as read last; undefined until it is (`loadApps`). Outside React. */
export const appListing = (id: string): AppListing | undefined => state.apps?.find((a) => a.id === id)
export const appManifest = (id: string): AppManifest | undefined => appListing(id)?.manifest

/** Reads the apps now, for code that needs one outside React (nothing may have read them yet); a component uses the hooks. */
export function loadApps(): Promise<void> {
  // From now on main's `changed` event reads them again, as after a hook's read.
  readFor ??= ''
  return read()
}

/** Hears every change of what was read, outside React. */
export const onAppsChange = subscribe

/** Every app of the Marketplace; null until they are read. */
export const useApps = () => useAppsState().apps
export const useApp = (id: string | undefined) => useAppsState().apps?.find((a) => a.id === id)
export const useAppRepositories = () => useAppsState().repositories
/** The apps updated a moment ago (ids). */
export const useUpdatedApps = () => useAppsState().updated
