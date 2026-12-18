/**
 * Preload of extensions' service workers and `chrome-extension://` pages on identity partitions (registered by
 * features/browsers/main/extensions/runtime.ts after electron-chrome-extensions' own, built as
 * `out/preload/extension-namespace.cjs`).
 *
 * A workaround, the POC's (docs/architecture/browser-extensions-plan.md, decision 12): Chromium 156 gives extension
 * contexts their own `browser` namespace, which electron-chrome-extensions does not patch. `browser.windows` stays
 * undefined and 1Password's background, which uses `browser.*`, threw at startup. This points each of `browser`'s APIs
 * at `chrome`'s, the library's. Checked by `browser-namespace.test.ts` (the function) and wave 2's matrix (1Password's
 * background starts): drop it once the library patches `browser` itself.
 */
import { contextBridge } from 'electron'

/**
 * Points every API of the extension's `browser` namespace at `chrome`'s. Runs in the extension's main world through
 * `executeInMainWorld`, which sends its source alone: it must name nothing outside itself.
 */
export function pointBrowserAtChrome(): void {
  const scope = globalThis as unknown as { chrome?: Record<string, unknown>; browser?: Record<string, unknown> }
  const chrome = scope.chrome
  const browser = scope.browser
  if (!chrome || !browser || browser === chrome) return
  for (const key of Object.keys(chrome)) {
    if (browser[key] === chrome[key]) continue
    try {
      Object.defineProperty(browser, key, { value: chrome[key], enumerable: true, configurable: true })
    } catch (err) {
      console.warn('browser.' + key + ': ' + String(err))
    }
  }
}

/** The preload runs here: an extension's service worker, or one of its pages (popup, options, offscreen). */
export function inExtension(processType: string | undefined, href: string | undefined): boolean {
  return processType === 'service-worker' || !!href?.startsWith('chrome-extension://')
}

if (inExtension(process.type, (globalThis as { location?: { href?: string } }).location?.href)) {
  contextBridge.executeInMainWorld({ func: pointBrowserAtChrome })
}
