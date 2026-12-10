import { useEffect, useState } from 'react'
import { attachablesClient } from '@/lib/clients'
import { ignore } from '@/lib/report'


// Artifact files never change once written, so their data URLs are kept for the app's lifetime.
const cache = new Map<string, Promise<string | null>>()

/** Data URL of an image inside an artifact's folder; undefined while loading, null when missing. */
export function useArtifactImage(sessionId: string, artifactId: string, file: string | undefined): string | null | undefined {
  const key = file ? `${sessionId}/${artifactId}/${file}` : ''
  const [loaded, setLoaded] = useState<{ key: string; url: string | null } | null>(null)

  useEffect(() => {
    if (!file) return
    let request = cache.get(key)
    if (!request) {
      request = attachablesClient.image(sessionId, artifactId, file).catch(() => null)
      cache.set(key, request)
    }
    let cancelled = false
    void request.then((url) => {
      if (url === null) cache.delete(key)
      if (!cancelled) setLoaded({ key, url })
    }).catch(ignore)
    return () => {
      cancelled = true
    }
  }, [key, sessionId, artifactId, file])

  if (!file) return null
  return loaded?.key === key ? loaded.url : undefined
}
