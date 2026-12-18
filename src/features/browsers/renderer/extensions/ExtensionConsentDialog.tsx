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
import { report } from '@/lib/report'
import type { PreparedExtension } from '../../shared'
import { consentWords } from '../../shared/extension-copy'
import { browserExtensionsClient } from '../client'
import { ExtensionCallout } from './ExtensionCallout'
import { ExtensionIcon } from './ExtensionIcon'

/**
 * The one question before an extension is added (canvas boards 2b, 2f, 4c; an update's review, 4k): which identity,
 * what it can do there, what does not work in Renshi (a warning that grows with it; "Add anyway" when most of it
 * doesn't), "Agents can’t use it unless you say so". One that cannot load gets the same dialog with Cancel alone.
 * Mounted by the workspace (the store's "Add to Chrome", task E) and by Settings (a pasted link, a folder, a review).
 * The words: `consentWords` (shared/extension-copy.ts).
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
  const words = consent ? consentWords(consent) : null
  const finish = async (add: boolean) => {
    if (!prepared) return
    // A store extension's download (the store's button) or move shows as its row, which says a failure too: the
    // dialog goes at once rather than wait over it (an update's review and a folder are answered here). One failing
    // before any row (the question no longer held, refused at once) says so in a toast.
    if (add && prepared.consent.extension.source === 'store' && !prepared.consent.update) {
      setError('')
      onClose(true)
      report(browserExtensionsClient.install(prepared.token), `Could not add ${prepared.consent.extension.name}`)
      return
    }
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
      <AlertDialogContent container={container} className="data-[size=default]:sm:max-w-md">
        <AlertDialogHeader>
          <div className="flex items-center gap-3">
            <ExtensionIcon icon={consent?.extension.icon} className="size-6" />
            <AlertDialogTitle>{words?.title}</AlertDialogTitle>
          </div>
          <AlertDialogDescription>{words?.source}</AlertDialogDescription>
        </AlertDialogHeader>
        {!!consent?.can.length && (
          <div className="flex flex-col gap-1.5">
            <p className="text-xs font-medium text-muted-foreground">{words?.canLabel}</p>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm marker:text-muted-foreground">
              {consent.can.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        )}
        {words?.callout && (
          <ExtensionCallout tone={words.callout.tone} title={words.callout.title}>
            {words.callout.gaps.map((gap) => (
              <p key={gap.what}>
                <span className="font-semibold">{gap.what}</span> {gap.why}
              </p>
            ))}
            {words.callout.lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </ExtensionCallout>
        )}
        {words?.notices.map((notice) => (
          <ExtensionCallout key={notice.title} tone={notice.tone} title={notice.title}>
            {notice.lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </ExtensionCallout>
        ))}
        {words?.scope && <p className="text-xs text-muted-foreground">{words.scope}</p>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          {/* Nothing is added by a stray Enter: Cancel holds the focus. */}
          <AlertDialogCancel autoFocus>Cancel</AlertDialogCancel>
          {words?.action && (
            <Button disabled={busy} onClick={() => void finish(true)}>
              {words.action}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
