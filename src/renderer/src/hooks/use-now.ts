import { useCallback, useSyncExternalStore } from 'react'

export const SECOND = 1000
export const MINUTE = 60_000

/** One timer per interval, shared by every component that reads it; stopped when nobody does. */
interface Clock {
  now: number
  listeners: Set<() => void>
  timer?: ReturnType<typeof setInterval>
}

const clocks = new Map<number, Clock>()

function clock(interval: number): Clock {
  let c = clocks.get(interval)
  if (!c) clocks.set(interval, (c = { now: Date.now(), listeners: new Set() }))
  return c
}

/** The time the clock of `interval` last gave its readers. */
export const clockNow = (interval: number): number => clock(interval).now

function tick(interval: number) {
  const now = Date.now()
  // Slower clocks take the time too, without re-rendering their readers: a card moving from the second tick to the
  // minute one never reads an older time than the one that made it move, so it cannot flip back.
  for (const [i, c] of clocks) if (i >= interval) c.now = Math.max(c.now, now)
  for (const listener of clocks.get(interval)?.listeners ?? []) listener()
}

/** Calls `listener` every `interval` ms; exported for its tests, components read `useNow`. */
export function subscribeClock(interval: number, listener: () => void): () => void {
  const c = clock(interval)
  if (!c.listeners.size) {
    c.now = Math.max(c.now, Date.now())
    c.timer = setInterval(() => tick(interval), interval)
  }
  c.listeners.add(listener)
  return () => {
    c.listeners.delete(listener)
    if (c.listeners.size) return
    clearInterval(c.timer)
    if (clocks.get(interval) === c) clocks.delete(interval)
  }
}

/** The time, renewed every `interval` ms (a minute by default) by a timer all its readers share. */
export function useNow(interval = MINUTE): number {
  const listen = useCallback((listener: () => void) => subscribeClock(interval, listener), [interval])
  return useSyncExternalStore(listen, () => clockNow(interval))
}

/**
 * The time for a timer counting from `since` (a turn's start): renewed every second for its first minute, while it
 * reads "38s", then every minute. No `since`: every minute.
 */
export function useTimerNow(since: number | undefined): number {
  const minute = useNow(MINUTE)
  // A stale minute only makes the timer look younger, so it errs towards the second tick, never past it.
  const young = since !== undefined && minute - since < MINUTE
  return useNow(young ? SECOND : MINUTE)
}
