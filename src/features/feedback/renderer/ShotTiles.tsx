import { useState } from 'react'
import { PencilIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import type { Shot } from './feedback-store'
import { editShot, removeShot } from './flow'
import { AttachedTile } from './Tiles'

/** The screenshots in the report, one tile each: a press shows it; on hover, the pencil marks it up, × removes it. */
export function ShotTiles({ shots }: { shots: Shot[] }) {
  const [seeing, setSeeing] = useState<number | null>(null)
  const seen = seeing === null ? null : shots[seeing]
  return (
    <>
      {shots.map((shot, i) => (
        <AttachedTile
          key={shot.id}
          label={`See screenshot ${i + 1}`}
          removeLabel={`Remove screenshot ${i + 1}`}
          onOpen={() => setSeeing(i)}
          onRemove={() => removeShot(shot.id)}
          actions={
            <Button variant="secondary" size="icon-xs" className="rounded-full" aria-label={`Mark up or blur screenshot ${i + 1}`} onClick={() => editShot(shot.id)}>
              <PencilIcon />
            </Button>
          }
        >
          <img src={shot.url} alt="" className="size-full object-cover object-top" />
        </AttachedTile>
      ))}
      <Dialog open={!!seen} onOpenChange={(o) => !o && setSeeing(null)}>
        <DialogContent className="sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>{`Screenshot ${(seeing ?? 0) + 1}`}</DialogTitle>
            <DialogDescription className="sr-only">The picture as it will be sent.</DialogDescription>
          </DialogHeader>
          {seen && <img src={seen.url} alt="" className="max-h-[calc(100vh-12rem)] w-full rounded-md border object-contain" />}
          {seen && (
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  setSeeing(null)
                  editShot(seen.id)
                }}
              >
                <PencilIcon data-icon="inline-start" />
                Mark up or blur
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </>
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
