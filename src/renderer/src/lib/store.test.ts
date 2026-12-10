import { describe, expect, it, vi } from 'vitest'
import { createStore } from './store'

describe('createStore', () => {
  it('holds its state, set with a value or an updater', () => {
    const store = createStore(1)
    expect(store.get()).toBe(1)
    store.set(2)
    store.set((n) => n * 10)
    expect(store.get()).toBe(20)
  })

  it('tells its listeners of a change of identity only, until they unsubscribe', () => {
    const store = createStore({ n: 1 })
    const listener = vi.fn()
    const off = store.subscribe(listener)
    store.set((s) => s)
    expect(listener).not.toHaveBeenCalled()
    store.set({ n: 1 })
    expect(listener).toHaveBeenCalledTimes(1)
    off()
    store.set({ n: 2 })
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('starts once, on first use, never at creation', () => {
    const start = vi.fn((store: { set: (n: number) => void }) => store.set(5))
    const store = createStore(0, start)
    expect(start).not.toHaveBeenCalled()
    expect(store.get()).toBe(5)
    store.subscribe(() => {})
    store.get()
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('starts on a first subscribe too', () => {
    const start = vi.fn()
    const store = createStore(0, start)
    store.subscribe(() => {})
    expect(start).toHaveBeenCalledTimes(1)
  })
})
