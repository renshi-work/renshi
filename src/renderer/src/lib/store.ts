import { useSyncExternalStore } from 'react'

/** State the renderer mirrors from main (settings, projects, sessions…), read by components through `useStore`. */
export interface Store<S> {
  get(): S
  /** Replaces the state (or derives it from the current one); listeners only hear a change of identity. */
  set(next: S | ((state: S) => S)): void
  subscribe(listener: () => void): () => void
}

/**
 * A store holding `initial`. `start` runs once, on the first `get` or `subscribe`: that is where a store asks main for
 * its state and listens to its events, so importing the module (in a Node test, say) touches no `window`.
 */
export function createStore<S>(initial: S, start?: (store: Store<S>) => void): Store<S> {
  let state = initial
  let started = !start
  const listeners = new Set<() => void>()
  const begin = () => {
    if (started) return
    started = true
    start?.(store)
  }
  const store: Store<S> = {
    get: () => {
      begin()
      return state
    },
    set: (next) => {
      const value = typeof next === 'function' ? (next as (state: S) => S)(state) : next
      if (Object.is(value, state)) return
      state = value
      for (const listener of [...listeners]) listener()
    },
    subscribe: (listener) => {
      begin()
      listeners.add(listener)
      return () => void listeners.delete(listener)
    }
  }
  return store
}

/**
 * The part of a store's state `select` picks, re-rendering when it changes. `select` must return a part of the state
 * (or a primitive), never a new object or array: React compares snapshots by identity.
 */
export function useStore<S, T>(store: Store<S>, select: (state: S) => T): T {
  return useSyncExternalStore(store.subscribe, () => select(store.get()))
}
