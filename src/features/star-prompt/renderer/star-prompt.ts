import { createStore } from '@/lib/store'

/** The feature's own localStorage keys: the messages sent so far, and whether the prompt was answered. */
export const STAR_PROMPT_KEYS = { sent: 'renshi:star-prompt:sent', done: 'renshi:star-prompt:done' } as const

/** Messages sent before Renshi asks: well past a first try. */
export const THRESHOLD = 10

export const REPO_URL = 'https://github.com/renshi-work/renshi'

/** Where the prompt keeps its state (localStorage in the app, a map in the tests). Either call may throw. */
export interface PromptStorage {
  get(key: string): string | null
  set(key: string, value: string): void
}

function count(storage: PromptStorage): number {
  const n = Number(storage.get(STAR_PROMPT_KEYS.sent))
  return Number.isInteger(n) && n > 0 ? n : 0
}

function done(storage: PromptStorage): boolean {
  return storage.get(STAR_PROMPT_KEYS.done) === 'true'
}

/** One more message sent: counted up to the threshold, not at all once the prompt is done. */
export function recordSent(storage: PromptStorage): void {
  try {
    if (done(storage)) return
    const n = count(storage)
    if (n < THRESHOLD) storage.set(STAR_PROMPT_KEYS.sent, String(n + 1))
  } catch {
    // Storage that cannot be written never asks.
  }
}

/**
 * Whether to ask: enough messages sent and not answered yet. Never when storage fails, reading or writing: a prompt that
 * cannot remember its answer would come back every launch.
 */
export function shouldAsk(storage: PromptStorage): boolean {
  try {
    if (done(storage) || count(storage) < THRESHOLD) return false
    storage.set(STAR_PROMPT_KEYS.sent, String(THRESHOLD))
    return true
  } catch {
    return false
  }
}

/** Answered (starred or dismissed): never asked again on this machine. */
export function markDone(storage: PromptStorage): void {
  try {
    storage.set(STAR_PROMPT_KEYS.done, 'true')
  } catch {
    // Nothing to do: `shouldAsk` reads the same storage.
  }
}

const local: PromptStorage = {
  get: (key) => window.localStorage.getItem(key),
  set: (key, value) => window.localStorage.setItem(key, value)
}

/** Whether the prompt is wanted now, read at launch and updated as messages are sent. */
export const starPromptStore = createStore(false, (store) => store.set(shouldAsk(local)))

export function recordMessageSent(): void {
  recordSent(local)
  starPromptStore.set(shouldAsk(local))
}

/** Answered: never asked again, even if the window closes before the toast has left. */
export function answerStarPrompt(): void {
  markDone(local)
}

/** Answered, and the toast has left. */
export function dismissStarPrompt(): void {
  markDone(local)
  starPromptStore.set(false)
}
