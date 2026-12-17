import { useState } from 'react'
import { CheckIcon, DownloadIcon, RefreshCwIcon, Share2Icon } from 'lucide-react'
import type { AppInstallStatus, AppListing } from '../../shared'
import type { ChatId } from '../../../../shared/core/ids'
import type { FolderArtifact } from '../apps'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { CopyAppDialog } from '../sharing/CopyAppDialog'
import { IncludeAppDialog } from '../sharing/IncludeAppDialog'
import { InstallAppDialog } from './InstallAppDialog'
import { PublishAppDialog } from '../sharing/PublishAppDialog'
import { useAnnounceConnectors } from '../connector/use-announce-connectors'
import { renshiSessions } from '../runtime/app-runtime'
import { showInstalled } from './after-install'
import { errorMessage } from '@/lib/errors'
import { appsClient } from '../client'

/**
 * The header action of a folder artifact holding an app: "Install" (its files into
 * `~/renshi/apps/you/<name>/`, then the install dialog, then the app full screen at its home),
 * "Update app" when the agent changed it since (every installation compiles again), else "Installed". A shared
 * app: "Publish…" (PublishAppDialog), else "Published". Off while the agent writes, and while the changes do
 * not work with the installed data (the line under the title says so).
 */
export function InstallAppButton({
  sessionId,
  chatId,
  artifact,
  status,
  app,
  onChanged,
  onError
}: {
  sessionId: string
  chatId: ChatId
  artifact: FolderArtifact
  status: AppInstallStatus
  /** The app it was installed as. */
  app: AppListing | undefined
  /** The status has to be read again. */
  onChanged: () => void
  onError: (message: string) => void
}) {
  const announce = useAnnounceConnectors()
  const [busy, setBusy] = useState(false)
  const [installing, setInstalling] = useState<string | null>(null)
  // The workspace, which the Publish and Include dialogs cover.
  const [pane, setPane] = useState<HTMLElement | null>(null)
  const [publishing, setPublishing] = useState(false)
  const [copying, setCopying] = useState(false)
  const [including, setIncluding] = useState(false)

  const install = async () => {
    setBusy(true)
    onError('')
    try {
      let appId = status.app
      if (!appId || status.outdated) {
        const result = await appsClient.install(sessionId, artifact.id)
        if (!result.ok) return setIncluding(true)
        appId = result.app
        void announce(appId, result.connectorAdded)
      }
      if (!status.installations) setInstalling(appId)
      onChanged()
    } catch (err) {
      onError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const shared = !!status.repository
  const done = !status.outdated && (shared || status.installations > 0)
  const update = !!status.app && status.installations > 0
  const blocked = busy || artifact.writing || (!!status.data && status.data.state !== 'works')
  return (
    <>
      {done ? (
        <Button variant="ghost" size="sm" disabled>
          <CheckIcon data-icon="inline-start" />
          {shared ? 'Published' : 'Installed'}
        </Button>
      ) : shared ? (
        <Button
          size="sm"
          disabled={blocked || !app}
          onClick={(e) => {
            setPane(e.currentTarget.closest('section'))
            setPublishing(true)
          }}
        >
          <Share2Icon data-icon="inline-start" />
          Publish…
        </Button>
      ) : (
        <Button variant="outline" size="sm" disabled={blocked} onClick={(e) => {
            setPane(e.currentTarget.closest('section'))
            void install()
          }}>
          {busy ? <Spinner data-icon="inline-start" /> : update ? <RefreshCwIcon data-icon="inline-start" /> : <DownloadIcon data-icon="inline-start" />}
          {update ? 'Update app' : 'Install'}
        </Button>
      )}
      <InstallAppDialog
        key={installing ?? ''}
        appId={installing}
        builtIn={{ sessionId, artifactId: artifact.id }}
        open={!!installing}
        onOpenChange={(open) => !open && setInstalling(null)}
        onInstalled={(installation, manifest) => {
          onChanged()
          showInstalled(installation, manifest, { session: { id: sessionId, project: renshiSessions.get().find((s) => s.id === sessionId)?.project ?? '' } })
        }}
      />
      {app && (
        <>
          <PublishAppDialog
            app={app}
            sessionId={sessionId}
            artifactId={artifact.id}
            chatId={chatId}
            container={pane}
            open={publishing}
            onOpenChange={setPublishing}
            onPublished={onChanged}
            onCopy={() => setCopying(true)}
          />
          <IncludeAppDialog app={app} sessionId={sessionId} artifactId={artifact.id} chatId={chatId} container={pane} open={including} onOpenChange={setIncluding} />
          <CopyAppDialog app={app} open={copying} onOpenChange={setCopying} onCopied={onChanged} />
        </>
      )}
    </>
  )
}
