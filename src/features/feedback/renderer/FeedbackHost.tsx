import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CameraIcon, EyeOffIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { ScreenshotEditor } from '../../captures/renderer'
import { Button } from '@renshi/design/components/button'
import { useTelemetryScope } from '@/hooks/use-telemetry-scope'
import { cn } from '@/lib/utils'
import { useFeedback } from './feedback-store'
import { FeedbackDialog } from './FeedbackDialog'
import { cancelRecording, cancelTake, captureScreenshot, reopenKeptDraft, saveEdit, stopEditing, stopRecording } from './flow'
import { clipTime, MAX_RECORDING_MS } from './recording'

/** Whether this build can send feedback (it has Sentry): every entry point hides without it. */
export function useFeedbackAvailable(): boolean {
  return useTelemetryScope()?.crashReports === true
}

/**
 * Send feedback, mounted once by App: the dialog, the bars of Take screenshot and Start recording, and the screenshot editor, each
 * in its phase, and the draft kept across a restart. `chatId`: the chat on screen ("Conversation").
 */
export function FeedbackHost({ chatId }: { chatId: ChatId | null }) {
  const available = useFeedbackAvailable()
  const phase = useFeedback((s) => s.phase)
  // A restart for Screen Recording: the report the user was writing opens again.
  useEffect(() => {
    if (available) void reopenKeptDraft()
  }, [available])
  if (!available) return null
  return (
    <>
      <FeedbackDialog chatId={chatId} />
      {phase === 'taking' && <CaptureBar />}
      {phase === 'recording' && <RecordingBar />}
      {phase === 'editing' && <ShotEditor />}
    </>
  )
}

/** The gap between a bar and its corner, in CSS px. */
const INSET = 16

/**
 * Where the bars sit: the bottom-right corner of the chat pane (`data-chat-pane`, SessionView) when a session is
 * on screen, so a browser's native view on the right never covers it; else the window's. Follows the pane's resizes,
 * and the user going elsewhere (another session is another pane, Settings none) while the bar is up.
 */
function useBarCorner(): { right: number; bottom: number } {
  const [corner, setCorner] = useState({ right: INSET, bottom: INSET })
  useEffect(() => {
    let pane: Element | null = null
    const place = () => {
      const r = pane?.isConnected ? pane.getBoundingClientRect() : null
      const next = r && r.width > 0 ? { right: window.innerWidth - r.right + INSET, bottom: window.innerHeight - r.bottom + INSET } : { right: INSET, bottom: INSET }
      setCorner((c) => (c.right === next.right && c.bottom === next.bottom ? c : next))
    }
    const resized = new ResizeObserver(place)
    const follow = () => {
      const found = document.querySelector('[data-chat-pane]')
      if (found === pane) return
      if (pane) resized.unobserve(pane)
      pane = found
      if (pane) resized.observe(pane)
      place()
    }
    follow()
    const tree = new MutationObserver(follow)
    tree.observe(document.body, { childList: true, subtree: true })
    window.addEventListener('resize', place)
    return () => {
      tree.disconnect()
      resized.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [])
  return corner
}

/**
 * A bar the dialog steps aside for, while the app stays usable (`data-overlay-ignore`: the browser stays live). Low on
 * the right of the chat pane (`useBarCorner`).
 */
function Bar({ label, children }: { label: string; children: ReactNode }) {
  const corner = useBarCorner()
  return createPortal(
    <div
      data-overlay-ignore
      role="toolbar"
      aria-label={label}
      style={{ right: corner.right, bottom: corner.bottom }}
      className="fixed z-50 flex animate-in items-center gap-2 rounded-xl bg-popover p-1.5 pl-3 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 fade-in slide-in-from-bottom-2"
    >
      {children}
    </div>,
    document.body
  )
}

/** Take screenshot: Capture when the screen is set up. */
function CaptureBar() {
  return (
    <Bar label="Take a screenshot">
      <CameraIcon className="size-4 text-muted-foreground" />
      <Button size="sm" autoFocus onClick={() => void captureScreenshot()}>
        Capture
      </Button>
      <Button variant="ghost" size="sm" onClick={cancelTake}>
        Cancel
      </Button>
    </Bar>
  )
}

/** Record: the time recorded (of at most two minutes), Stop keeps it, Cancel drops it. */
function RecordingBar() {
  const since = useFeedback((s) => s.recordingSince)
  const [now, setNow] = useState(() => performance.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), 250)
    return () => clearInterval(timer)
  }, [])
  const elapsed = since === null ? 0 : now - since
  return (
    <Bar label="Recording the window">
      <span className={cn('size-2.5 rounded-full bg-destructive', since !== null && 'animate-pulse')} aria-hidden />
      <span className="min-w-20 text-xs text-muted-foreground tabular-nums" aria-live="off">
        {since === null ? 'Starting…' : `${clipTime(elapsed)} / ${clipTime(MAX_RECORDING_MS)}`}
      </span>
      <Button size="sm" autoFocus disabled={since === null} onClick={() => void stopRecording()}>
        Stop
      </Button>
      <Button variant="ghost" size="sm" onClick={cancelRecording}>
        Cancel
      </Button>
    </Bar>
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
