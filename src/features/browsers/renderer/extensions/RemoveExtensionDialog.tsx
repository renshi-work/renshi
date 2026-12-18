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
import { removeWords } from '../../shared/extension-copy'
import { browserExtensionsClient } from '../client'
import { ExtensionIcon } from './ExtensionIcon'

/**
 * "Remove 1Password from Work?" (canvas board 4j): asked once, naming the extension and the identity, since what it
 * keeps on this computer goes (a password manager's account is not touched: said). Turning it off asks nothing. Mounted
 * by Settings and the toolbar's menus (task E).
 */
export function RemoveExtensionDialog({
  target,
  container,
  onClose
}: {
  /** The extension to remove (null: closed). */
  target: { identity: { id: string; name: string }; extension: { id: string; name: string; icon?: string } } | null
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
  const words = shown ? removeWords(shown.extension, shown.identity.name) : null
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
      <AlertDialogContent container={container}>
        <AlertDialogHeader>
          <div className="flex items-center gap-3">
            <ExtensionIcon icon={shown?.extension.icon} className="size-6" />
            <AlertDialogTitle>{words?.title}</AlertDialogTitle>
          </div>
          <AlertDialogDescription>{words?.body}</AlertDialogDescription>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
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
