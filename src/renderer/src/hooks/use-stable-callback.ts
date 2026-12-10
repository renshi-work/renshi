import { useCallback, useLayoutEffect, useRef } from 'react'

/**
 * A function that keeps its identity for the component's life and always calls the latest `fn`: for props of memoized
 * children (the transcript) that would otherwise get a new lambda per render. Not `useEffectEvent`: React allows that
 * one only inside Effects, never passed to other components, and its identity changes every render.
 */
export function useStableCallback<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn)
  useLayoutEffect(() => {
    latest.current = fn
  })
  return useCallback((...args: A) => latest.current(...args), [])
}
