import { CircleCheckIcon, UndoIcon, XIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { siteViewNoticeText, type SiteViewNotice } from './site-views'

/**
 * The row under a browser's toolbar after Add as a view or Remove view (placed like captures' `RecordingSavedRow`):
 * what was done, Undo and Dismiss. `compact` (a narrow panel) keeps its first sentence.
 */
export function SiteViewRow({
  notice,
  projectName,
  identityName,
  compact,
  onUndo,
  onDismiss
}: {
  notice: SiteViewNotice
  projectName: string
  /** The identity the view opens on: the row says a browser starts there. */
  identityName?: string
  compact: boolean
  onUndo: () => void
  onDismiss: () => void
}) {
  const text = siteViewNoticeText(notice, { projectName, identityName, compact })
  return (
    <div
      role="status"
      className="flex min-h-9 shrink-0 animate-in items-center gap-2 border-b bg-accent py-1 pr-2 pl-3 text-xs text-accent-foreground duration-150 fade-in slide-in-from-top-1 motion-reduce:animate-none"
    >
      <CircleCheckIcon className="size-3.5 shrink-0 text-success" />
      <span className="min-w-0 flex-1">
        {text.before}
        <b className="font-semibold">{text.name}</b>
        {text.after}
      </span>
      <Button variant="ghost" size="xs" onClick={onUndo}>
        <UndoIcon data-icon="inline-start" />
        Undo
      </Button>
      <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={onDismiss}>
        <XIcon />
      </Button>
    </div>
  )
}
