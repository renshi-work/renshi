import { useEffect, useMemo, useState } from 'react'
import { appHolder, type AppHolder, type AppManifest, type AppSource } from '../../shared'
import { useSettings } from '@/hooks/use-settings'
import { appsClient } from '../client'

/** An app being built in a session: its manifest (read again when the agent changes it) and whose key and connector it uses. */
export interface PreviewApp {
  source: Extract<AppSource, { kind: 'artifact' }>
  /** Null until read (or when the manifest cannot be read). */
  manifest: AppManifest | null
  /** The installation made from it (it runs as that one), else the preview's own. */
  holder: AppHolder
}

/** `artifactId` null: not an app (the hook still runs, as hooks must). */
export function usePreviewApp(sessionId: string, artifactId: string | null, version: number | string): PreviewApp | null {
  const settings = useSettings()
  const [manifest, setManifest] = useState<{ id: string; manifest: AppManifest } | null>(null)
  const source = useMemo(() => (artifactId ? { kind: 'artifact' as const, sessionId, artifactId } : null), [sessionId, artifactId])

  useEffect(() => {
    if (!source) return
    let live = true
    appsClient.sourceManifest(source).then(
      (m) => live && setManifest({ id: source.artifactId, manifest: m }),
      () => live && setManifest(null)
    )
    return () => {
      live = false
    }
  }, [source, version])

  if (!source) return null
  const holder = appHolder({ apps: settings.apps ?? [], appPreviews: settings.appPreviews }, source)
  if (!holder) return null
  return { source, manifest: manifest?.id === source.artifactId ? manifest.manifest : null, holder }
}
