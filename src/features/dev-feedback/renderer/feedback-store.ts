import { EMPTY_STATE, parseState, type FeedbackState } from './feedback-notes'

/**
 * A tiny external store over localStorage, so the notes survive a reload (and
 * a restart of `pnpm dev`, as long as the dev server keeps its port) and every
 * reader sees one state.
 */

const STORAGE_KEY = 'renshi:dev-feedback'

let cache: { raw: string | null; state: FeedbackState } = { raw: null, state: EMPTY_STATE }
const listeners = new Set<() => void>()

function read(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

export function getState(): FeedbackState {
  const raw = read()
  if (raw !== cache.raw) cache = { raw, state: parseState(raw) }
  return cache.state
}

export function saveState(state: FeedbackState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch (err) {
    console.warn('[dev feedback] could not save the notes', err)
  }
  for (const listener of listeners) listener()
}
