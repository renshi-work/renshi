import type { Handlers } from '../../../../shared/ipc-contract'
import type { ChromeImportCalls } from '../../shared'
import type { ChromeImports } from './index'

/** Main's side of `window.api.chromeImport` (given in src/main/index.ts): each call goes to the app's `ChromeImports`. */
export function chromeImportHandlers(imports: () => ChromeImports): Handlers<ChromeImportCalls> {
  return {
    browsers: () => imports().browsers(),
    contents: (browser, profile, identity) => imports().contents(browser, profile, identity),
    start: (request) => imports().start(request),
    cancel: (identity) => imports().cancel(identity),
    retry: (identity, part) => imports().retry(identity, part),
    progress: async () => imports().progress()
  }
}
