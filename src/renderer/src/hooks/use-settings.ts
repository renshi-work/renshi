import { DEFAULT_SETTINGS } from '../../../shared/settings'
import type { Settings, SettingsAction } from '../../../shared/app-settings'
import { createStore, useStore } from '@/lib/store'
import { settingsClient } from '@/lib/clients'
import { report } from '@/lib/report'

// Settings live in the main process (userData/settings.json); this mirrors them
// for every component that reads one. Main is asked on first use.
let loaded: Promise<void> | undefined
const store = createStore<Settings>(DEFAULT_SETTINGS, (store) => {
  loaded = settingsClient.get().then(store.set)
  settingsClient.on('changed', ({ settings }) => store.set(settings))
})

/** Resolves once the saved settings have replaced the defaults (the launch splash waits for it). */
export function settingsLoaded(): Promise<void> {
  store.get()
  return loaded!
}

/**
 * Applies one change in main (src/main/settings/actions.ts), where the screens and the agent's
 * tools share the rules. Rejects with a readable message when the change is refused.
 */
export function applySettings(action: SettingsAction): Promise<Settings> {
  return settingsClient.apply(action).then((next) => {
    store.set(next)
    return next
  })
}

/** `applySettings` for a change made where nothing shows a refusal (a switch, a menu): a refused one becomes a toast. */
export function saveSettings(action: SettingsAction): void {
  report(applySettings(action), 'Could not save the setting')
}

/** The settings as they are now, for handlers and stores outside React (read at call time). */
export const readSettings = (): Settings => store.get()

/** Hears every change of the settings, outside React. */
export const onSettingsChange = (listener: () => void): (() => void) => store.subscribe(listener)

/** The settings, read only: every change is an action, through `applySettings` or `saveSettings`. */
export function useSettings(): Settings {
  return useStore(store, (s) => s)
}
