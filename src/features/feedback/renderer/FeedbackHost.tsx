import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { CameraIcon, EyeOffIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { ScreenshotEditor } from '../../captures/renderer'
import { Button } from '@renshi/design/components/button'
import { useTelemetryScope } from '@/hooks/use-telemetry-scope'
import { cn } from '@/lib/utils'
import { useFeedback } from './feedback-store'
import { FeedbackDialog } from './FeedbackDialog'
import { cancelTake, captureAnother, saveEdit, stopEditing } from './flow'

/** Whether this build can send feedback (it has Sentry): every entry point hides without it. */
export function useFeedbackAvailable(): boolean {
  return useTelemetryScope()?.crashReports === true
}

/**
 * Send feedback, mounted once by App: the dialog, the capture bar of Take another and the screenshot editor, each in
 * its phase. `chatId`: the chat on screen ("Conversation").
 */
export function FeedbackHost({ chatId }: { chatId: ChatId | null }) {
  const available = useFeedbackAvailable()
  const phase = useFeedback((s) => s.phase)
  if (!available) return null
  return (
    <>
      <FeedbackDialog chatId={chatId} />
      {phase === 'taking' && <CaptureBar />}
      {phase === 'editing' && <ShotEditor />}
    </>
  )
}

/** The gap between the capture bar and its corner, in CSS px. */
const INSET = 16

/**
 * Where the capture bar sits: the bottom-right corner of the chat pane (`data-chat-pane`, SessionView) when a session is
 * on screen, so a browser's native view on the right never covers it; else the window's. Follows the pane's resizes.
 */
function useBarCorner(): { right: number; bottom: number } {
  const [corner, setCorner] = useState({ right: INSET, bottom: INSET })
  useEffect(() => {
    const pane = document.querySelector('[data-chat-pane]')
    if (!pane) return
    const update = () => {
      const r = pane.getBoundingClientRect()
      setCorner({ right: window.innerWidth - r.right + INSET, bottom: window.innerHeight - r.bottom + INSET })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(pane)
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [])
  return corner
}

/** Take another: the dialog has stepped aside and the app stays usable (`data-overlay-ignore`: the browser stays live). */
function CaptureBar() {
  const corner = useBarCorner()
  return createPortal(
    <div
      data-overlay-ignore
      role="toolbar"
      aria-label="Take another screenshot"
      style={corner}
      className="fixed z-50 flex animate-in items-center gap-2 rounded-xl bg-popover p-1.5 pl-3 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 fade-in slide-in-from-bottom-2"
    >
      <CameraIcon className="size-4 text-muted-foreground" />
      <Button size="sm" autoFocus onClick={() => void captureAnother()}>
        Capture
      </Button>
      <Button variant="ghost" size="sm" onClick={cancelTake}>
        Cancel
      </Button>
    </div>,
    document.body
  )
}

/** The captures' screenshot editor over the whole window, on a shot of the draft; Done keeps the flattened picture. */
function ShotEditor() {
  const shot = useFeedback((s) => s.draft?.shots.find((x) => x.id === s.editing))
  const [error, setError] = useState('')
  if (!shot) return null
  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-background">
      {/* The title bar's height: the OS draws its window buttons there. */}
      <div className="flex h-11 shrink-0 items-center justify-center text-sm font-medium app-drag">Edit screenshot</div>
      <ScreenshotEditor
        className="min-h-0 flex-1"
        start={{ of: 'image', image: shot.original, ...(shot.edit ?? {}) }}
        keepsSource
        saveLabel="Done"
        notice={
          <div className={cn('flex items-center gap-2 border-b px-3 py-1.5 text-xs', error ? 'text-destructive' : 'text-muted-foreground')}>
            {!error && <EyeOffIcon className="size-3.5" />}
            {error || 'Blurred areas are removed from the picture, not just covered.'}
          </div>
        }
        onSave={async (save) => saveEdit(shot.id, save)}
        onCancel={stopEditing}
        onError={setError}
      />
    </div>,
    document.body
  )
}
