import { CheckIcon } from 'lucide-react'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { cn } from '@/lib/utils'
import type { FeedbackBatch, FeedbackNote, TargetStatus } from './feedback-notes'

export type MarkedNote = {
  note: FeedbackNote
  /** The note's number in the prompt of its batch. */
  number: number
  batch: FeedbackBatch
}

type Props = {
  items: MarkedNote[]
  statuses: Record<string, TargetStatus>
  registerMarker: (noteId: string) => (element: HTMLElement | null) => void
  registerOutline: (noteId: string) => (element: HTMLElement | null) => void
  onDone: (noteId: string) => void
}

/**
 * The open notes of the current screen, each written out next to its element,
 * with the element itself outlined in the colour of the note's batch status.
 * A card is placed by `usePageTargets`, and stays hidden while its element is
 * gone; `UnpinnedNotes` shows those notes instead.
 */
export function PageMarkers({ items, statuses, registerMarker, registerOutline, onDone }: Props) {
  return (
    <>
      {items.map((item) => (
        <div
          key={`outline-${item.note.id}`}
          ref={registerOutline(item.note.id)}
          hidden
          className={cn(
            'pointer-events-none fixed z-60 rounded-sm border-2',
            item.batch.sentAt ? 'border-warning bg-warning/5' : 'border-info bg-info/5'
          )}
        />
      ))}
      {items.map((item) => (
        <div key={item.note.id} ref={registerMarker(item.note.id)} hidden className="fixed z-60 w-56">
          <NoteCard
            item={item}
            hint={statuses[item.note.id] === 'changed' ? `The text here changed. Before: “${item.note.target?.text}”` : undefined}
            onDone={onDone}
          />
        </div>
      ))}
    </>
  )
}

/**
 * The open notes of the current screen that have no element to sit next to: a
 * note on the whole screen, or a note whose element is gone (or in a closed
 * tab or menu).
 */
export function UnpinnedNotes({ items, onDone }: { items: MarkedNote[]; onDone: (noteId: string) => void }) {
  return (
    <ul className="flex max-h-[50vh] w-56 flex-col gap-2 overflow-y-auto">
      {items.map((item) => (
        <li key={item.note.id}>
          <NoteCard
            item={item}
            hint={item.note.target ? `Element not on screen: “${item.note.target.text}”` : 'Whole screen'}
            onDone={onDone}
          />
        </li>
      ))}
    </ul>
  )
}

function NoteCard({
  item: { note, number, batch },
  hint,
  onDone
}: {
  item: MarkedNote
  hint?: string
  onDone: (noteId: string) => void
}) {
  const sent = !!batch.sentAt
  return (
    <div className="flex flex-col gap-1 rounded-md border bg-popover p-2 text-popover-foreground shadow-md">
      <div className="flex items-center justify-between gap-2">
        {/* Batch and note number, as in the prompt: "2.3" is note 3 of batch 2. */}
        <Badge variant={sent ? 'warning' : 'secondary'}>
          {batch.number}.{number} · {sent ? 'sent' : 'collecting'}
        </Badge>
        {sent && (
          <Button
            variant="outline"
            size="icon-xs"
            aria-label={`Mark note ${batch.number}.${number} done`}
            title="Mark done"
            onClick={() => onDone(note.id)}
          >
            <CheckIcon />
          </Button>
        )}
      </div>
      <p className="max-h-32 overflow-y-auto text-xs wrap-break-word whitespace-pre-wrap">{note.feedback}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
