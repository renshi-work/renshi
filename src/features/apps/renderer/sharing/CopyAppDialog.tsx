import { useState } from 'react'
import type { AppListing } from '../../shared'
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
import { Spinner } from '@renshi/design/components/spinner'
import { errorMessage } from '@/lib/errors'
import { appsClient } from '../client'
import { AppFactsBlock } from '../marketplace/AppFacts'

/** "Make your own copy of Flaky tests?": every installation of the app moves to the copy, which stops following its author's updates. */
export function CopyAppDialog({
  app,
  open,
  onOpenChange,
  onCopied
}: {
  app: AppListing
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The copy's id. */
  onCopied: (newAppId: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const author = app.included ? 'Renshi' : app.author
  const change = (next: boolean) => {
    setError('')
    onOpenChange(next)
  }
  const copy = async () => {
    setBusy(true)
    setError('')
    try {
      const id = await appsClient.copy(app.id)
      change(false)
      onCopied(id)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <AlertDialog open={open} onOpenChange={(next) => !busy && change(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Make your own copy of {app.manifest.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Your copy stops getting {author ? `${author}'s` : 'its'} updates. Your views, data and key stay.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AppFactsBlock app={app} />
        {error && <p className="text-sm text-destructive">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          {/* Not an AlertDialogAction: the dialog stays open on an error. */}
          <Button autoFocus disabled={busy} onClick={() => void copy()}>
            {busy && <Spinner data-icon="inline-start" />}
            Make my own copy
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
