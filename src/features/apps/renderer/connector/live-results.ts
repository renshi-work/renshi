import { useEffect, useSyncExternalStore, type RefObject } from 'react'

/** An app's pages shown live in one chat at most: each is a frame running the app, the others wait as a placeholder. */
export const LIVE_RESULTS = 4

/**
 * Which of a chat's app results run their page now (`AppResult`): those near the visible area (`near`), the latest
 * to come near first, at most `max`. "Show" on a waiting one brings it to the front, so it runs and the oldest waits.
 * Plain state, tested without a window.
 */
export class LiveResults {
  /** By chat: the results near the visible area, oldest first. */
  private near = new Map<string, string[]>()
  private listeners = new Set<() => void>()
  private version = 0

  constructor(private readonly max = LIVE_RESULTS) {}

  /** A result came near the visible area (`at`: true), or left it; one shown on demand comes to the front. */
  set(chat: string, key: string, at: boolean) {
    const list = (this.near.get(chat) ?? []).filter((k) => k !== key)
    if (at) list.push(key)
    if (list.length) this.near.set(chat, list)
    else this.near.delete(chat)
    this.version++
    for (const listener of [...this.listeners]) listener()
  }

  /** Whether the result runs its page now. */
  live(chat: string, key: string): boolean {
    const list = this.near.get(chat) ?? []
    return list.slice(-this.max).includes(key)
  }

  /** Whether it is near the visible area at all (else it shows nothing but its reserved height). */
  isNear(chat: string, key: string): boolean {
    return (this.near.get(chat) ?? []).includes(key)
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  snapshot = () => this.version
}

const results = new LiveResults()

/** How far from the visible area a result still runs: one screen above and below. */
const MARGIN = '100% 0px 100% 0px'

/**
 * Whether the result in `place` runs its page now, and its "Show" (it waits because more are near). Watched while
 * mounted: one scrolled far away stops, and the frame is made again from what was kept when it comes back.
 */
export function useLiveResult(chat: string, key: string, place: RefObject<HTMLElement | null>): { live: boolean; near: boolean; show(): void } {
  useSyncExternalStore(results.subscribe, results.snapshot)
  useEffect(() => {
    const element = place.current
    if (!element) return
    const observer = new IntersectionObserver(([entry]) => results.set(chat, key, entry.isIntersecting), { rootMargin: MARGIN })
    observer.observe(element)
    return () => {
      observer.disconnect()
      results.set(chat, key, false)
    }
  }, [chat, key, place])
  return { live: results.live(chat, key), near: results.isNear(chat, key), show: () => results.set(chat, key, true) }
}
