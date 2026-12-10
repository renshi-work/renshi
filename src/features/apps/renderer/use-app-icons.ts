import { useMemo } from 'react'
import { isOptionalKey } from '../shared'
import { useApp, useApps } from './use-apps'

/**
 * Every app's logo (its manifest's icon, as a data URL), by app id, for the places that show an
 * installation without building it: the Settings sidebar, sidebar views, session tabs.
 */
export function useAppIcons(): Record<string, string | undefined> {
  const apps = useApps()
  return useMemo(() => Object.fromEntries((apps ?? []).map((a) => [a.id, a.icon])), [apps])
}

/** One app's logo; undefined while unknown or when it has none. */
export const useAppIcon = (appId: string | undefined): string | undefined => useApp(appId)?.icon

/** The keys each app needs (optional ones left out), by app id (an update that added one shows on the installations without it). */
export function useAppKeyNames(): Record<string, string[]> {
  const apps = useApps()
  return useMemo(() => Object.fromEntries((apps ?? []).map((a) => [a.id, (a.manifest.keys ?? []).filter((k) => !isOptionalKey(k)).map((k) => k.name)])), [apps])
}
