import type { ChromeBrowsers, ChromeImportProgress } from '../../shared'
import { createStore, useStore } from '@/lib/store'
import { errorMessage } from '@/lib/errors'
import { ignore } from '@/lib/report'
import { chromeImportClient } from '../client'

/**
 * What main says of imports, mirrored: the installed browsers and their profiles (`browsers()`, read on first use and
 * again whenever a dialog opens), and the imports underway or ended this launch, per identity (`progress()` once, then
 * the `progress` event).
 */

const browsers = createStore<ChromeBrowsers | null>(null, (store) => {
  readBrowsers(store.set)
})

function readBrowsers(set: (found: ChromeBrowsers) => void): Promise<void> {
  return chromeImportClient.browsers().then(set, (err: unknown) => set({ error: errorMessage(err) }))
}

/** Reads the browsers again (a dialog opening, Try again on 2c). */
export const refreshChromeBrowsers = (): Promise<void> => readBrowsers(browsers.set)

/** The installed browsers (null until read). */
export const useChromeBrowsers = (): ChromeBrowsers | null => useStore(browsers, (s) => s)

const imports = createStore<ReadonlyMap<string, ChromeImportProgress>>(new Map(), (store) => {
  const put = (progress: ChromeImportProgress) => store.set((now) => new Map(now).set(progress.identity, progress))
  chromeImportClient.on('progress', ({ progress }) => put(progress))
  chromeImportClient.progress().then((list) => {
    // An event that came first is newer than what the read found.
    store.set((now) => {
      const next = new Map(now)
      for (const p of list) if (!now.has(p.identity)) next.set(p.identity, p)
      return next
    })
  }, ignore)
})

/** The identity's import underway or ended this launch. */
export const useChromeImport = (identity: string): ChromeImportProgress | undefined => useStore(imports, (s) => s.get(identity))
