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
import { useProjects } from '@/hooks/use-projects'
import { useSettings } from '@/hooks/use-settings'
import { identityProjects, nameList } from './identities'
import { errorMessage } from '@/lib/errors'
import { browsersClient } from './client'

/** "Clear Admin's sign-ins?": it signs the identity out in every project that uses it, so they are named. */
export function ClearIdentityDialog({
  identity,
  container,
  onClose
}: {
  identity: { id: string; name: string } | null
  /** A pane (the workspace): the dialog and its scrim stay inside it. */
  container?: HTMLElement | null
  onClose: () => void
}) {
  useOverlayHold(!!identity && !!container)
  const settings = useSettings()
  const projects = useProjects()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // The name stays while the dialog fades out.
  const [shown, setShown] = useState(identity)
  if (identity && identity !== shown) setShown(identity)
  const users = shown ? identityProjects(settings, shown.id, new Map(projects.map((p) => [p.path, p.name]))) : []
  const dismiss = () => {
    setError('')
    onClose()
  }
  const clear = async () => {
    if (!identity) return
    setBusy(true)
    try {
      await browsersClient.clearIdentity(identity.id)
      dismiss()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <AlertDialog open={!!identity} onOpenChange={(open) => !open && dismiss()}>
      <AlertDialogContent size="sm" container={container}>
        <AlertDialogHeader>
          <AlertDialogTitle>Clear {shown?.name}’s sign-ins?</AlertDialogTitle>
          {users.length > 0 && <AlertDialogDescription>Signs out {nameList(users)}.</AlertDialogDescription>}
          {error && <p className="text-sm text-destructive">{error}</p>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          {/* Not an AlertDialogAction: the dialog stays open on an error. */}
          <Button autoFocus disabled={busy} onClick={() => void clear()}>
            Clear
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
