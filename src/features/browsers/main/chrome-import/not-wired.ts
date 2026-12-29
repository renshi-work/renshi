import type { ChromeReader } from './types'

/**
 * Stands in for `read/`'s reader until it is merged (src/main/index.ts, `chromeReader`): every call says so. The lead
 * deletes this file when `createChromeReader` is plugged in.
 */
export function notWiredChromeReader(_options: { root?: string }): ChromeReader {
  const no = async (): Promise<never> => {
    throw new Error('Import from Chrome is not wired to a reader yet.')
  }
  return { browsers: no, contents: no, cookieKey: no, cookies: no, bookmarks: no, visits: no, extensions: no }
}
