import { useState } from 'react'
import type { AppListing } from '../../shared'
import type { ChatId } from '../../../../shared/core/ids'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { FieldError } from '@renshi/design/components/field'
import { Spinner } from '@renshi/design/components/spinner'
import { AppLogo } from '../AppLogo'
import { useOverlayHold } from '@/hooks/use-overlay-open'
import { errorMessage } from '@/lib/errors'
import { appsClient } from '../client'
import { chatsClient } from '@/lib/clients'

/** "Update app" when another session changed the app since: the agent brings those changes in first. */
export function IncludeAppDialog({
  app,
  sessionId,
  artifactId,
  chatId,
  container,
  open,
  onOpenChange
}: {
  app: AppListing
  sessionId: string
  artifactId: string
  chatId: ChatId
  /** The workspace, which the dialog covers. */
  container: HTMLElement | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  useOverlayHold(open)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const include = async () => {
    setBusy(true)
    setError('')
    try {
      await chatsClient.send(chatId, await appsClient.includePublished(sessionId, artifactId), 'share_dialog')
      onOpenChange(false)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md" container={container} showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AppLogo icon={app.icon} name={app.manifest.name} size="md" />
            Update {app.manifest.name}
          </DialogTitle>
          <DialogDescription>
            <span className="text-foreground">{app.manifest.name} was updated from another session. This one has to include it first.</span>
          </DialogDescription>
        </DialogHeader>
        {error && <FieldError>{error}</FieldError>}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button autoFocus disabled={busy} onClick={() => void include()}>
            {busy && <Spinner data-icon="inline-start" />}
            Include it with the agent
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
