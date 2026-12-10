import { useCallback, useEffect, useState } from 'react'
import type { AppInstallStatus } from '../../shared'
import type { FolderArtifact } from '../apps'
import { useApps } from '../use-apps'
import { appsClient } from '../client'

/**
 * Whether the app in a folder artifact (null: the artifact is not an app) is installed, shared, behind the artifact, and
 * works with the installed data; read again when its files change, when the agent is done writing, and when the
 * Marketplace changes. Null until read.
 */
export function useAppInstallStatus(sessionId: string, artifact: FolderArtifact | null): { status: AppInstallStatus | null; refresh: () => void } {
  const [read, setRead] = useState<{ artifact: string; status: AppInstallStatus } | null>(null)
  const [turn, setTurn] = useState(0)
  const apps = useApps()
  const refresh = useCallback(() => setTurn((n) => n + 1), [])
  const id = artifact?.id

  useEffect(() => {
    if (!id) return
    let live = true
    appsClient.status(sessionId, id).then(
      (status) => live && setRead({ artifact: id, status }),
      () => live && setRead({ artifact: id, status: { installations: 0, outdated: false } })
    )
    return () => {
      live = false
    }
  }, [sessionId, id, artifact?.updatedAt, artifact?.writing, apps, turn])

  return { status: read && read.artifact === id ? read.status : null, refresh }
}
