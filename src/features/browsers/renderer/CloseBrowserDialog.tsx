import { useState } from 'react'
import type { BrowserId } from '../../../shared/core/ids'
import type { BrowserChat } from './browsers'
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
import { browsersClient } from './client'

/** "Close Admin?" in the workspace (`container`), asked only while a chat's agent is acting in the browser. */
export function CloseBrowserDialog({
  browser,
  container,
  onClose
}: {
  browser: { id: BrowserId; name: string; driver?: BrowserChat } | null
  /** The workspace panel: the dialog and its scrim stay inside it. */
  container: HTMLElement | null
  onClose: () => void
}) {
  useOverlayHold(!!browser)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // The name stays while the dialog fades out.
  const [shown, setShown] = useState(browser)
  if (browser && browser !== shown) setShown(browser)
  const dismiss = () => {
    setError('')
    onClose()
  }
  const close = async () => {
    if (!browser) return
    setBusy(true)
    try {
      await browsersClient.close(browser.id)
      dismiss()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <AlertDialog open={!!browser} onOpenChange={(open) => !open && dismiss()}>
      <AlertDialogContent size="sm" container={container}>
        <AlertDialogHeader>
          <AlertDialogTitle>Close {shown?.name}?</AlertDialogTitle>
          {shown?.driver && (
            <AlertDialogDescription>
              Chat {shown.driver.slot} ({shown.driver.name}) is using it.
            </AlertDialogDescription>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          {/* Not an AlertDialogAction: the dialog stays open on an error. */}
          <Button autoFocus disabled={busy} onClick={() => void close()}>
            Close
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
