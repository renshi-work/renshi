import { useState } from 'react'
import { CameraIcon, EyeIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { cn } from '@/lib/utils'
import type { Shot } from './feedback-store'
import { editShot, MAX_SHOTS, removeShot, takeAnother } from './flow'
import { TILE } from './ItemRow'

/** The screenshots' thumbnails (a press shows it; See, Edit and Remove on each), then Take another. */
export function Shots({ shots }: { shots: Shot[] }) {
  const [seeing, setSeeing] = useState<number | null>(null)
  const seen = seeing === null ? null : shots[seeing]
  return (
    <div className="flex flex-wrap items-start gap-2">
      {shots.map((shot, i) => (
        <div key={shot.id} className={cn('group/shot relative', TILE)}>
          <button
            type="button"
            className="size-full overflow-hidden rounded-md border outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`See screenshot ${i + 1}`}
            onClick={() => setSeeing(i)}
          >
            <img src={shot.url} alt="" className="size-full object-cover object-top" />
          </button>
          <div className="absolute top-1 right-1 flex gap-0.5 opacity-0 transition-opacity group-focus-within/shot:opacity-100 group-hover/shot:opacity-100">
            <Button variant="secondary" size="icon-xs" aria-label={`See screenshot ${i + 1}`} tabIndex={-1} onClick={() => setSeeing(i)}>
              <EyeIcon />
            </Button>
            <Button variant="secondary" size="icon-xs" aria-label={`Edit screenshot ${i + 1}`} onClick={() => editShot(shot.id)}>
              <PencilIcon />
            </Button>
            <Button variant="secondary" size="icon-xs" aria-label={`Remove screenshot ${i + 1}`} onClick={() => removeShot(shot.id)}>
              <Trash2Icon />
            </Button>
          </div>
        </div>
      ))}
      {shots.length < MAX_SHOTS && (
        <Button variant="outline" className={cn(TILE, 'flex-col gap-1 text-xs')} onClick={takeAnother}>
          {shots.length ? <PlusIcon /> : <CameraIcon />}
          {shots.length ? 'Take another' : 'Take a screenshot'}
        </Button>
      )}
      <Dialog open={!!seen} onOpenChange={(o) => !o && setSeeing(null)}>
        <DialogContent className="sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>{`Screenshot ${(seeing ?? 0) + 1}`}</DialogTitle>
            <DialogDescription className="sr-only">The picture as it will be sent.</DialogDescription>
          </DialogHeader>
          {seen && <img src={seen.url} alt="" className="max-h-[calc(100vh-10rem)] w-full rounded-md border object-contain" />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** The screenshots as sent, full width: Preview's section. */
export function ShotPictures({ shots }: { shots: Shot[] }) {
  return (
    <div className="flex flex-col gap-2">
      {shots.map((shot, i) => (
        <img key={shot.id} src={shot.url} alt={`Screenshot ${i + 1}`} className="w-full rounded-md border" />
      ))}
    </div>
  )
}
