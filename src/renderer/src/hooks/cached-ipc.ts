import { useEffect, useState } from 'react'
import { ignore } from '@/lib/report'

/**
 * A hook over an IPC call made once per window and shared by every caller: `fallback` until it
 * answers, and asked again by the next caller after a failure.
 */
export function cachedIpc<T>(fetch: () => Promise<T>, fallback: T): () => T {
  let cached: Promise<T> | null = null
  return function useCachedIpc() {
    const [value, setValue] = useState<T>(fallback)
    useEffect(() => {
      let live = true
      cached ??= fetch().catch(() => {
        cached = null
        return fallback
      })
      void cached.then((v) => live && setValue(v)).catch(ignore)
      return () => {
        live = false
      }
    }, [])
    return value
  }
}
