import { useState } from 'react'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@renshi/design/components/alert-dialog'
import { Button } from '@renshi/design/components/button'
import { useOverlayHold } from '@/hooks/use-overlay-open'
import { errorMessage } from '@/lib/errors'
import { browserExtensionsClient } from '../client'

/**
 * "Remove 1Password from Work?" (canvas board 4j): asked once, naming the extension and the identity, since what it
 * keeps on this computer goes. Mounted by Settings (task F) and the toolbar's menus (task E). Wave 0's plain version;
 * task F draws it as the board does.
 */
export function RemoveExtensionDialog({
  target,
  container,
  onClose
}: {
  /** The extension to remove (null: closed). */
  target: { identity: { id: string; name: string }; extension: { id: string; name: string } } | null
  /** A pane (the workspace): the dialog and its scrim stay inside it. */
  container?: HTMLElement | null
  onClose: () => void
}) {
  useOverlayHold(!!target && !!container)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // The names stay while the dialog fades out.
  const [shown, setShown] = useState(target)
  if (target && target !== shown) setShown(target)
  const remove = async () => {
    if (!target) return
    setBusy(true)
    try {
      await browserExtensionsClient.remove(target.identity.id, target.extension.id)
      setError('')
      onClose()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <AlertDialog open={!!target} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent size="sm" container={container}>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Remove {shown?.extension.name} from {shown?.identity.name}?
          </AlertDialogTitle>
          <AlertDialogDescription>What it keeps on this computer goes with it.</AlertDialogDescription>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel autoFocus>Cancel</AlertDialogCancel>
          <Button variant="destructive" disabled={busy} onClick={() => void remove()}>
            Remove
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
