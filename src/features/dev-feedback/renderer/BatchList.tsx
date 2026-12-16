import { useState } from 'react'
import {
  CheckCheckIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  ExternalLinkIcon,
  FileDownIcon,
  ImageIcon,
  PencilIcon,
  SendIcon,
  Trash2Icon
} from 'lucide-react'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Textarea } from '@renshi/design/components/textarea'
import { cn } from '@/lib/utils'
import { systemClient } from '@/lib/clients'
import { errorMessage } from '@/lib/errors'
import {
  batchStatus,
  buildPrompt,
  deleteBatch,
  deleteNote,
  markSent,
  notesOf,
  orderNotes,
  setBatchDone,
  setNoteDone,
  setNoteFeedback,
  type BatchStatus,
  type FeedbackBatch,
  type FeedbackNote,
  type FeedbackState,
  type FeedbackTarget,
  type TargetStatus
} from './feedback-notes'
import { PushForm } from './PushForm'

type Props = {
  state: FeedbackState
  /** The key of the screen shown now (screen-context.ts). */
  screenKey: string
  /** Element status of the open notes of the current screen, by note id. */
  statuses: Record<string, TargetStatus>
  onChange: (state: FeedbackState) => void
  /** Outlines the element of the note under the pointer. */
  onPreview: (target?: FeedbackTarget) => void
  /** The batch whose push form is open, in place of its notes. */
  pushing: string | null
  onPushing: (batchId: string | null) => void
}

const statusBadge: Record<BatchStatus, { variant: 'outline' | 'warning' | 'success'; label: string }> = {
  collecting: { variant: 'outline', label: 'Collecting' },
  sent: { variant: 'warning', label: 'Sent' },
  done: { variant: 'success', label: 'Done' }
}

/** Every batch, newest first, with its notes and the actions of its status. */
export function BatchList({ state, screenKey, statuses, onChange, onPreview, pushing, onPushing }: Props) {
  // A done batch starts closed and the others open; this holds the exceptions.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set())
  // What was just handed over, for a short confirmation on its button.
  const [handed, setHanded] = useState<{ batchId: string; how: 'copied' | 'saved' } | null>(null)
  const [error, setError] = useState('')

  const toggle = (batchId: string) =>
    setToggled((previous) => {
      const next = new Set(previous)
      if (!next.delete(batchId)) next.add(batchId)
      return next
    })

  const handOver = async (batch: FeedbackBatch, notes: FeedbackNote[], how: 'copied' | 'saved') => {
    try {
      setError('')
      const prompt = buildPrompt(batch, notes)
      const api = window.devFeedback
      // Main's clipboard works without focus; a main process older than the preload has no handler yet.
      const copy = (text: string) => (api ? api.copy(text) : Promise.reject()).catch(() => navigator.clipboard.writeText(text))
      if (how === 'copied') await copy(prompt)
      else if (api) await copy(await api.saveBatch(batch.number, `${prompt}\n`))
      onChange(markSent(state, batch.id, new Date().toISOString()))
      setHanded({ batchId: batch.id, how })
      window.setTimeout(() => setHanded(null), 2000)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const openTicket = async (url: string) => {
    try {
      setError('')
      await systemClient.openExternal(url)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const batches = [...state.batches].sort((a, b) => b.number - a.number)

  return (
    <ul className="flex flex-col gap-2">
      {error && <li className="text-xs text-destructive">{error}</li>}
      {batches.map((batch) => {
        const notes = orderNotes(notesOf(state, batch.id))
        const status = batchStatus(batch, notes)
        const expanded = (status !== 'done') !== toggled.has(batch.id)
        const doneCount = notes.filter((note) => note.done).length
        const badge = statusBadge[status]
        const justHanded = handed?.batchId === batch.id ? handed.how : null
        return (
          <li key={batch.id} className="flex flex-col gap-2 rounded-md border p-2">
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" aria-expanded={expanded} onClick={() => toggle(batch.id)} className="min-w-0 flex-1 justify-start">
                {expanded ? <ChevronDownIcon data-icon="inline-start" /> : <ChevronRightIcon data-icon="inline-start" />}
                Batch {batch.number}
                <span className="truncate font-normal text-muted-foreground">
                  · {status === 'sent' ? `${doneCount} of ${notes.length} done` : `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}`}
                </span>
              </Button>
              <Badge variant={badge.variant}>{badge.label}</Badge>
              <Button variant="ghost" size="icon-sm" aria-label={`Delete batch ${batch.number}`} onClick={() => onChange(deleteBatch(state, batch.id))}>
                <Trash2Icon />
              </Button>
            </div>

            {pushing === batch.id && <PushForm batch={batch} notes={notes} onClose={() => onPushing(null)} />}
            {expanded && pushing !== batch.id && (
              <>
                <ul className="flex flex-col gap-1">
                  {notes.map((note, index) => (
                    <NoteRow
                      key={note.id}
                      note={note}
                      number={index + 1}
                      checkable={status !== 'collecting'}
                      onScreen={note.screen.key === screenKey}
                      elementGone={!note.done && statuses[note.id] === 'missing'}
                      onDone={(done) => onChange(setNoteDone(state, note.id, done))}
                      onEdit={(feedback) => onChange(setNoteFeedback(state, note.id, feedback))}
                      onDelete={() => onChange(deleteNote(state, note.id))}
                      onPreview={onPreview}
                    />
                  ))}
                </ul>
                <div className="flex flex-wrap justify-end gap-2">
                  {status === 'sent' && (
                    <Button variant="outline" size="sm" onClick={() => onChange(setBatchDone(state, batch.id, true))}>
                      <CheckCheckIcon data-icon="inline-start" />
                      Mark all done
                    </Button>
                  )}
                  {window.devFeedback && (
                    <Button
                      variant="outline"
                      size="sm"
                      title={`Writes .dev-feedback/batch-${batch.number}.md and copies its path`}
                      onClick={() => void handOver(batch, notes, 'saved')}
                    >
                      {justHanded === 'saved' ? <CheckIcon data-icon="inline-start" /> : <FileDownIcon data-icon="inline-start" />}
                      {justHanded === 'saved' ? 'Path copied' : 'Save to file'}
                    </Button>
                  )}
                  <Button variant="outline" size="sm" onClick={() => void handOver(batch, notes, 'copied')}>
                    {justHanded === 'copied' ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
                    {justHanded === 'copied' ? 'Copied' : status === 'collecting' ? 'Copy prompt' : 'Copy again'}
                  </Button>
                </div>
                {batch.ticket ? (
                  <Button variant="outline" size="sm" onClick={() => batch.ticket && void openTicket(batch.ticket.url)}>
                    <ExternalLinkIcon data-icon="inline-start" />
                    Open {batch.ticket.identifier}
                  </Button>
                ) : (
                  window.devFeedback && (
                    <Button size="sm" onClick={() => onPushing(batch.id)}>
                      <SendIcon data-icon="inline-start" />
                      Push to Linear
                    </Button>
                  )
                )}
              </>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function NoteRow({
  note,
  number,
  checkable,
  onScreen,
  elementGone,
  onDone,
  onEdit,
  onDelete,
  onPreview
}: {
  note: FeedbackNote
  number: number
  checkable: boolean
  onScreen: boolean
  elementGone: boolean
  onDone: (done: boolean) => void
  onEdit: (feedback: string) => void
  onDelete: () => void
  onPreview: (target?: FeedbackTarget) => void
}) {
  const where = note.target ? note.target.components?.at(-1)?.name ?? `<${note.target.tag}>` : 'Whole screen'
  // The text being edited; null while the note is only shown.
  const [editText, setEditText] = useState<string | null>(null)
  const saveEdit = () => {
    if (editText === null || !editText.trim()) return
    onEdit(editText)
    setEditText(null)
  }
  return (
    <li
      className="flex items-start gap-2 rounded-sm bg-muted/50 p-2"
      onMouseEnter={() => onScreen && onPreview(note.target)}
      onMouseLeave={() => onPreview()}
    >
      {checkable && (
        <Button
          variant={note.done ? 'default' : 'outline'}
          size="icon-xs"
          aria-pressed={!!note.done}
          aria-label={`Note ${number} done`}
          onClick={() => onDone(!note.done)}
        >
          {note.done && <CheckIcon />}
        </Button>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-center gap-1 font-mono text-xs text-muted-foreground" title={note.screen.label}>
          <span className="truncate">
            {number}. {where}
            {!onScreen && ` · ${note.screen.label}`}
          </span>
          {note.screenshot && <ImageIcon className="size-3 shrink-0" aria-label="Has a screenshot" />}
        </span>
        {editText === null ? (
          <span className={cn('text-xs wrap-break-word whitespace-pre-wrap', note.done && 'text-muted-foreground line-through')}>
            {note.feedback}
          </span>
        ) : (
          <>
            <Textarea
              autoFocus
              value={editText}
              onChange={(event) => setEditText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) saveEdit()
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setEditText(null)
                }
              }}
              aria-label={`Feedback of note ${number}`}
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setEditText(null)}>
                Cancel
              </Button>
              <Button size="sm" onClick={saveEdit} disabled={!editText.trim()}>
                Save
              </Button>
            </div>
          </>
        )}
        {elementGone && <Badge variant="destructive">Element not on screen</Badge>}
      </div>
      {editText === null && (
        <Button variant="ghost" size="icon-xs" aria-label={`Edit note ${number}`} onClick={() => setEditText(note.feedback)}>
          <PencilIcon />
        </Button>
      )}
      <Button variant="ghost" size="icon-xs" aria-label={`Delete note ${number}`} onClick={onDelete}>
        <Trash2Icon />
      </Button>
    </li>
  )
}
