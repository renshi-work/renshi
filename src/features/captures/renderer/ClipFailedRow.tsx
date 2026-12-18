import { CameraIcon, CircleAlertIcon, XIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { clipNoticeText, type ClipNotice } from './clip-notice'

/**
 * The row a browser shows under its toolbar when a clip could not read a picture: Take screenshot (the ⇧⌘S path)
 * instead, or Dismiss. `compact` (a narrow pane) keeps the button short.
 */
export function ClipFailedRow({
  notice,
  compact,
  canScreenshot,
  onScreenshot,
  onDismiss
}: {
  notice: ClipNotice
  compact: boolean
  /** Off while the page cannot be shot (recording, picking, a screenshot under way). */
  canScreenshot: boolean
  onScreenshot: () => void
  onDismiss: () => void
}) {
  return (
    <div
      role="alert"
      className="flex h-8 shrink-0 animate-in items-center gap-2 border-b bg-accent px-3 text-xs text-accent-foreground duration-150 fade-in slide-in-from-top-1 motion-reduce:animate-none"
    >
      <CircleAlertIcon className="size-3.5 shrink-0 text-destructive" />
      <span className="truncate">{clipNoticeText(notice)}</span>
      <Button variant="outline" size="xs" className="ml-auto" disabled={!canScreenshot} onClick={onScreenshot}>
        <CameraIcon data-icon="inline-start" />
        {compact ? 'Screenshot' : 'Take screenshot'}
      </Button>
      <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={onDismiss}>
        <XIcon />
      </Button>
    </div>
  )
}
