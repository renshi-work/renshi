import { useEffect, useState, type ReactNode } from 'react'
import { CircleCheckIcon, PlayIcon, RefreshCwIcon, Trash2Icon, VideoIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { cn } from '@/lib/utils'
import { report } from '@/lib/report'
import { feedbackClient } from './client'
import { keepDraft, recheckRecordingAccess, removeClip, restartForRecording, startRecording } from './flow'
import { clipTime, type Clip } from './recording'
import { TILE } from './ItemRow'

/**
 * The Recording row, on: Start recording (the dialog steps aside, `startRecording`), or the clip's thumbnail (a press
 * plays it; Play and Remove on it) and Record again (a tile like Take another: it replaces the clip); beside them why
 * the last one did not record (without macOS's leave, `AccessSteps` in place of the tile).
 */
export function Recording({ clip, problem }: { clip: Clip | null; problem: string | null }) {
  const [playing, setPlaying] = useState(false)
  const blocked = problem === 'permission' || problem === 'relaunch'
  // Off to System Settings: the draft is kept (turning the leave on may quit Renshi). Back: the leave may be on.
  useEffect(() => {
    if (!blocked) return
    const keep = () => report(keepDraft(), 'Could not keep the report for a restart')
    const recheck = () => void recheckRecordingAccess()
    window.addEventListener('blur', keep)
    window.addEventListener('focus', recheck)
    return () => {
      window.removeEventListener('blur', keep)
      window.removeEventListener('focus', recheck)
    }
  }, [blocked])
  // Start recording cannot work yet: the steps take its place.
  if (blocked && !clip) return <AccessSteps allowed={problem === 'relaunch'} />
  const again = !!clip
  return (
    <div className="flex flex-col gap-2">
      {/* The screenshots' gap: Record again lines up with Take another. */}
      <div className="flex items-start gap-2">
        {clip && (
          <div className={cn('group/shot relative shrink-0', TILE)}>
            <button
              type="button"
              className="size-full overflow-hidden rounded-md border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Play the recording"
              onClick={() => setPlaying(true)}
            >
              {/* #t: the picture a little in, not the first (often blank) frame. */}
              <video src={`${clip.url}#t=0.5`} muted preload="metadata" className="pointer-events-none size-full object-cover object-top" />
            </button>
            <span className="pointer-events-none absolute bottom-1 left-1 rounded-sm bg-background/80 px-1 text-2xs tabular-nums">{clipTime(clip.ms)}</span>
            <div className="absolute top-1 right-1 flex gap-0.5 opacity-0 transition-opacity group-focus-within/shot:opacity-100 group-hover/shot:opacity-100">
              <Button variant="secondary" size="icon-xs" aria-label="Play the recording" tabIndex={-1} onClick={() => setPlaying(true)}>
                <PlayIcon />
              </Button>
              <Button variant="secondary" size="icon-xs" aria-label="Remove the recording" onClick={removeClip}>
                <Trash2Icon />
              </Button>
            </div>
            <Dialog open={playing} onOpenChange={setPlaying}>
              <DialogContent className="sm:max-w-5xl">
                <DialogHeader>
                  <DialogTitle>Recording</DialogTitle>
                  <DialogDescription className="sr-only">The video as it will be sent.</DialogDescription>
                </DialogHeader>
                <video src={clip.url} controls autoPlay className="max-h-[calc(100vh-10rem)] w-full rounded-md border bg-muted" />
              </DialogContent>
            </Dialog>
          </div>
        )}
        {!blocked && (
          <Button variant="outline" className={cn(TILE, 'shrink-0 flex-col gap-1 text-xs')} onClick={() => void startRecording()}>
            {again ? <RefreshCwIcon /> : <VideoIcon />}
            {again ? 'Record again' : 'Start recording'}
          </Button>
        )}
        {problem && !blocked && <span className="min-w-0 pt-0.5 text-xs text-destructive">{problem}</span>}
      </div>
      {/* Record again without macOS's leave: the steps under the clip. */}
      {blocked && <AccessSteps allowed={problem === 'relaunch'} />}
    </div>
  )
}

/**
 * Without macOS's Screen Recording leave, in place of Start recording: the two steps it takes, the next one's button
 * the primary. `allowed`: the leave is on (a new process sees it), only the restart is left; the draft is kept for it.
 */
function AccessSteps({ allowed }: { allowed: boolean }) {
  return (
    <div className="flex flex-col gap-1.5 text-xs">
      <span className="text-muted-foreground">To record, Renshi needs Screen Recording permission:</span>
      <ol className="grid grid-cols-[auto_auto_auto] items-center justify-start gap-x-2 gap-y-1.5">
        <AccessStep n={1} done={allowed} label="Turn it on for Renshi">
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

/** One step: its number (a check once done), what to do, and its button in the column of buttons. */
function AccessStep({ n, done = false, label, children }: { n: number; done?: boolean; label: ReactNode; children: ReactNode }) {
  return (
    <li className="contents">
      {done ? (
        <CircleCheckIcon className="size-4 text-success" aria-label="Done" />
      ) : (
        <span className="flex size-4 items-center justify-center rounded-full border text-2xs tabular-nums">{n}</span>
      )}
      <span className={cn(done && 'text-muted-foreground line-through')}>{label}</span>
      <span className="flex h-6 items-center">{children}</span>
    </li>
  )
}
