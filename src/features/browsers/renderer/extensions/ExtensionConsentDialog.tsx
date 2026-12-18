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
import type { PreparedExtension } from '../../shared'
import { browserExtensionsClient } from '../client'
import { ExtensionIcon } from './ExtensionIcon'

/**
 * The one question before an extension is added (canvas boards 2b, 2f, 4c; an update's review, 4k): which identity,
 * what it can do there, what does not work in Renshi, "Agents can’t use it unless you say so". Mounted by the workspace
 * (the store's "Add to Chrome", task E) and by Settings (a pasted link, a folder, a review: task F). Wave 0's plain
 * version; task F draws it as the boards do.
 */
export function ExtensionConsentDialog({
  prepared,
  container,
  onClose
}: {
  /** The extension read and waiting (null: closed). */
  prepared: PreparedExtension | null
  /** A pane (the workspace): the dialog and its scrim stay inside it. */
  container?: HTMLElement | null
  /** Closed: `added` once it is being added. */
  onClose: (added: boolean) => void
}) {
  useOverlayHold(!!prepared && !!container)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // The extension stays while the dialog fades out.
  const [shown, setShown] = useState(prepared)
  if (prepared && prepared !== shown) setShown(prepared)
  const consent = shown?.consent
  const finish = async (add: boolean) => {
    if (!prepared) return
    setBusy(true)
    try {
      if (add) await browserExtensionsClient.install(prepared.token)
      else await browserExtensionsClient.cancel(prepared.token)
      setError('')
      onClose(add)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <AlertDialog open={!!prepared} onOpenChange={(open) => !open && void finish(false)}>
      <AlertDialogContent size="sm" container={container}>
        <AlertDialogHeader>
          <div className="flex items-center gap-2">
            <ExtensionIcon icon={consent?.extension.icon} />
            <AlertDialogTitle>
              {consent?.update ? `Turn ${consent.extension.name} on with more access?` : `Add ${consent?.extension.name} to ${consent?.identity.name}?`}
            </AlertDialogTitle>
          </div>
          <AlertDialogDescription>
            {consent?.refused ??
              `It runs in every ${consent?.identity.name} browser${consent?.projects.length ? `, in ${consent.projects.join(' and ')}` : ''}. Agents can’t use it unless you say so.`}
          </AlertDialogDescription>
          {!!consent?.can.length && (
            <ul className="flex flex-col gap-1 text-sm">
              {consent.can.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          {consent?.gaps.map((gap) => (
            <p key={gap.what} className="text-sm text-muted-foreground">
              {gap.what} {gap.why}
            </p>
          ))}
          {error && <p className="text-sm text-destructive">{error}</p>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel autoFocus>Cancel</AlertDialogCancel>
          {!consent?.refused && (
            <Button variant={consent?.support === 'most-missing' ? 'outline' : 'default'} disabled={busy} onClick={() => void finish(true)}>
              {consent?.support === 'most-missing' ? 'Add anyway' : consent?.update ? 'Turn on' : 'Add extension'}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
