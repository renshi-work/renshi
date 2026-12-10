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
import type { SessionTerminals } from './use-session-terminals'

const listFormat = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })

/**
 * "Close the terminal?" / "Close zsh?" in the workspace (`container`), asked only while something runs in one of the
 * shells (`TerminalInfo.running`): closing them stops it, so what runs is named.
 */
export function CloseTerminalDialog({ terminals, container }: { terminals: SessionTerminals; container: HTMLElement | null }) {
  const { closing, list } = terminals
  useOverlayHold(!!closing)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // The question stays while the dialog fades out.
  const [shown, setShown] = useState(closing)
  if (closing && closing !== shown) setShown(closing)
  const running = shown ? list.filter((t) => shown.ids.includes(t.id) && t.running).map((t) => t.running!) : []
  const names = [...new Set(running)]
  const dismiss = () => {
    setError('')
    terminals.stopClosing()
  }
  const close = async () => {
    if (!closing) return
    setBusy(true)
    try {
      await Promise.all(closing.ids.map((id) => terminals.close(id)))
      dismiss()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <AlertDialog open={!!closing} onOpenChange={(open) => !open && dismiss()}>
      <AlertDialogContent size="sm" container={container}>
        <AlertDialogHeader>
          <AlertDialogTitle>{shown?.title}</AlertDialogTitle>
          {names.length > 0 && (
            <AlertDialogDescription>
              {listFormat.format(names)} {names.length > 1 ? 'are' : 'is'} still running. Closing stops {names.length > 1 ? 'them' : 'it'}.
            </AlertDialogDescription>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          {/* Not an AlertDialogAction: the dialog stays open on an error. */}
          <Button autoFocus variant="destructive" disabled={busy} onClick={() => void close()}>
            Close
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
