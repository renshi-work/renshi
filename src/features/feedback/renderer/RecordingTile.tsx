import { useEffect, useState, type ReactNode } from 'react'
import { CircleCheckIcon, PlayIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { cn } from '@/lib/utils'
import { report } from '@/lib/report'
import { feedbackClient } from './client'
import { keepDraft, recheckRecordingAccess, removeClip, restartForRecording } from './flow'
import { clipTime, type Clip } from './recording'
import { AttachedTile } from './Tiles'

/** The recording in the report: its picture and length; a press plays it, × removes it (Start recording again after). */
export function ClipTile({ clip }: { clip: Clip }) {
  const [playing, setPlaying] = useState(false)
  return (
    <>
      <AttachedTile label="Play the recording" removeLabel="Remove the recording" onOpen={() => setPlaying(true)} onRemove={removeClip}>
        <span className="relative block size-full bg-muted">
          {/* #t: the picture a little in, not the first (often blank) frame. */}
          <video src={`${clip.url}#t=0.5`} muted preload="metadata" className="pointer-events-none size-full object-cover object-top" />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex size-7 items-center justify-center rounded-full bg-background/90 shadow-sm">
              <PlayIcon className="size-3.5 fill-current" />
            </span>
          </span>
          <span className="absolute bottom-1 left-1 rounded-sm bg-background/90 px-1 text-2xs tabular-nums">{clipTime(clip.ms)}</span>
        </span>
      </AttachedTile>
      {/* Beside the tile, not in its button: a click in the dialog would bubble to it. */}
      <Dialog open={playing} onOpenChange={setPlaying}>
        <DialogContent className="sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>Recording</DialogTitle>
            <DialogDescription className="sr-only">The video as it will be sent.</DialogDescription>
          </DialogHeader>
          <video src={clip.url} controls autoPlay className="max-h-[calc(100vh-10rem)] w-full rounded-md border bg-muted" />
        </DialogContent>
      </Dialog>
    </>
  )
}

/**
 * Without macOS's Screen Recording leave, under the tiles after Start recording: the two steps it takes, the next one's
 * button the primary. `allowed`: the leave is on (a new process sees it), only the restart is left; the draft is kept
 * for it (on Restart, and when the window loses focus: turning the leave on may quit Renshi).
 */
export function AccessSteps({ allowed }: { allowed: boolean }) {
  useEffect(() => {
    const keep = () => report(keepDraft(), 'Could not keep the report for a restart')
    const recheck = () => void recheckRecordingAccess()
    window.addEventListener('blur', keep)
    window.addEventListener('focus', recheck)
    return () => {
      window.removeEventListener('blur', keep)
      window.removeEventListener('focus', recheck)
    }
  }, [])
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3 text-xs">
      <span className="font-medium">To record, turn on Screen Recording for Renshi</span>
      <ol className="flex flex-col gap-2">
        <AccessStep n={1} done={allowed} label="Turn it on in System Settings">
          {!allowed && (
            <Button size="xs" onClick={() => report(feedbackClient.openRecordingSettings(), 'Could not open System Settings')}>
              Open System Settings
            </Button>
          )}
        </AccessStep>
        <AccessStep
          n={2}
          label={
            <>
              Restart Renshi <span className="text-muted-foreground">(your report is kept)</span>
            </>
          }
        >
          <Button size="xs" variant={allowed ? 'default' : 'outline'} onClick={() => report(restartForRecording(), 'Could not restart Renshi')}>
            Restart
          </Button>
        </AccessStep>
      </ol>
    </div>
  )
}

/** One step: its number (a check once done), what to do, its button at the right. */
function AccessStep({ n, done = false, label, children }: { n: number; done?: boolean; label: ReactNode; children: ReactNode }) {
  return (
    <li className="flex h-6 items-center gap-2">
      {done ? (
        <CircleCheckIcon className="size-4 shrink-0 text-success" aria-label="Done" />
      ) : (
        <span className="flex size-4 shrink-0 items-center justify-center rounded-full border text-2xs tabular-nums">{n}</span>
      )}
      <span className={cn('min-w-0 flex-1', done && 'text-muted-foreground line-through')}>{label}</span>
      {children}
    </li>
  )
}
