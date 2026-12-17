import type { AppPageCall, AppSource } from '../shared'
import { callAppServer } from './apps'

/**
 * The calls pages make of their app's server.ts. A page is known by an id Renshi's window gives its frame, never by its
 * own word: its calls' `signal` fires when it goes.
 */
const pages = new Map<string, AbortController>()

export function callFromPage(source: AppSource, name: string, args: unknown[], { page, session }: AppPageCall): Promise<unknown> {
  const open = pages.get(page) ?? new AbortController()
  pages.set(page, open)
  return callAppServer(source, name, args, { caller: { kind: 'page' }, session, signal: open.signal })
}

/** A page closed, or every one (the window's document was replaced). */
export function pageClosed(page?: string) {
  for (const id of page === undefined ? [...pages.keys()] : [page]) {
    pages.get(id)?.abort()
    pages.delete(id)
  }
}
