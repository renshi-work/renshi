import { useContext, useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { ChevronDownIcon, ChevronUpIcon, PencilIcon, XIcon } from 'lucide-react'
import { isUnknownPart, NEEDS_NEWER } from '../../../../shared/core/newer'
import type { MessagePart, QueuedMessage } from '../../../../shared/core/transcript'
import { Button } from '@renshi/design/components/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { AttachmentPill, AttachmentPillContext } from '@/chat/composer/AttachmentPill'
import { MessageEditor } from '@/chat/composer/MessageEditor'
import { docToParts, hasText, partsToDoc } from '@/chat/composer/message-editor'
import { attachableTitle } from '@/attachables'
import { cn } from '@/lib/utils'

/** Rows shown before "+n". */
const SHOWN = 3

/**
 * The messages waiting for the agent's turn to end, joined to the top of the composer: each with Send now (Stop and
 * send while the agent works), Edit (in place: the send key saves, Escape cancels) and Remove. A header only when paused
 * (Resume) or folded (`folded`: a question is up).
 */
export function QueueTray({
  queue,
  paused,
  running,
  folded,
  editing,
  onEditingChange,
  onSendNow,
  onRemove,
  onEdit,
  onResume
}: {
  queue: QueuedMessage[]
  paused: boolean
  running: boolean
  folded: boolean
  /** The message being edited (↑ in an empty message box asks for the last one). */
  editing: string | null
  onEditingChange: (id: string | null) => void
  onSendNow: (id: string) => void
  onRemove: (id: string) => void
  onEdit: (id: string, parts: MessagePart[]) => void
  onResume: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [open, setOpen] = useState(false)
  if (!queue.length) return null
  const shut = folded && !open
  const rows = shut ? [] : expanded ? queue : queue.slice(0, SHOWN)
  const more = shut ? 0 : queue.length - rows.length
  return (
    <div className="flex flex-col border-b py-1" role="list" aria-label="Queued messages">
      {(paused || folded) && (
        <div className="flex items-center gap-2 px-3 py-0.5 text-xs text-muted-foreground">
          <button
            type="button"
            className="flex items-center gap-1 hover:text-foreground"
            aria-expanded={!shut}
            onClick={() => folded && setOpen(!open)}
            disabled={!folded}
          >
            {queue.length} queued{paused && ' · paused'}
            {folded && (shut ? <ChevronDownIcon className="size-3" /> : <ChevronUpIcon className="size-3" />)}
          </button>
          {paused && (
            <Button variant="ghost" size="xs" className="ml-auto" onClick={onResume}>
              Resume
            </Button>
          )}
        </div>
      )}
      {rows.map((message, i) =>
        editing === message.id ? (
          <QueuedEditor
            key={message.id}
            index={i}
            message={message}
            onSave={(parts) => {
              onEdit(message.id, parts)
              onEditingChange(null)
            }}
            onCancel={() => onEditingChange(null)}
          />
        ) : (
          <QueuedRow
            key={message.id}
            index={i}
            message={message}
            running={running}
            onSendNow={() => onSendNow(message.id)}
            onEdit={() => onEditingChange(message.id)}
            onRemove={() => onRemove(message.id)}
          />
        )
      )}
      {more > 0 && (
        <button type="button" className="self-start px-3 py-0.5 text-xs text-muted-foreground hover:text-foreground" onClick={() => setExpanded(true)}>
          +{more}
        </button>
      )}
    </div>
  )
}

function QueuedRow({
  index,
  message,
  running,
  onSendNow,
  onEdit,
  onRemove
}: {
  index: number
  message: QueuedMessage
  running: boolean
  onSendNow: () => void
  onEdit: () => void
  onRemove: () => void
}) {
  const ctx = useContext(AttachmentPillContext)
  return (
    <div
      role="listitem"
      tabIndex={0}
      className="group flex min-h-7 items-center gap-2 px-3 text-sm outline-none focus-visible:bg-muted/50"
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) onSendNow()
        else if (e.key === 'Enter') onEdit()
        else if (e.key === 'Delete' || e.key === 'Backspace') onRemove()
        else return
        e.preventDefault()
      }}
    >
      <span className="w-3 shrink-0 text-xs text-muted-foreground tabular-nums">{index + 1}</span>
      <span className="min-w-0 flex-1 truncate">
        {message.parts.map((part, i) =>
          'text' in part ? (
            <span key={i}>{part.text.replace(/\s*\n\s*/g, ' ')}</span>
          ) : isUnknownPart(part) ? (
            <span key={i} className="text-muted-foreground">[{NEEDS_NEWER}]</span>
          ) : (
            <span key={i} className="mx-px">
              <AttachmentPill
                sessionId={ctx.sessionId}
                target={ctx.find(part.artifactId)}
                title=""
                onOpen={ctx.open ? (element) => ctx.open?.(part.artifactId, element) : undefined}
                noDetails={ctx.editing === part.artifactId}
              />
            </span>
          )
        )}
      </span>
      <div className="flex shrink-0 items-center gap-0.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
        <Button variant="ghost" size="xs" onClick={onSendNow}>
          {running ? 'Stop and send' : 'Send now'}
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-xs" aria-label="Edit" onClick={onEdit}>
              <PencilIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">Edit</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-xs" aria-label="Remove" onClick={onRemove}>
              <XIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">Remove</TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}

/** A queued message as a small message box: the send key saves, Escape cancels; the draft below is untouched. */
function QueuedEditor({ index, message, onSave, onCancel }: { index: number; message: QueuedMessage; onSave: (parts: MessagePart[]) => void; onCancel: () => void }) {
  const ctx = useContext(AttachmentPillContext)
  const editor = useRef<Editor | null>(null)
  const [content] = useState(() =>
    partsToDoc(message.parts, (id) => {
      const target = ctx.find(id)
      return target && 'artifact' in target ? attachableTitle(target.artifact) : ''
    })
  )
  /** Saved or cancelled: the blur that follows does nothing. */
  const done = useRef(false)
  const cancel = () => {
    done.current = true
    onCancel()
  }
  const save = () => {
    const e = editor.current
    if (!e || done.current) return
    done.current = true
    const parts = docToParts(e.getJSON())
    if (!hasText(e.state.doc) && !parts.some((p) => 'artifactId' in p)) return onCancel()
    onSave(parts)
  }
  // Leaving the row (a click elsewhere) keeps the edit, as a field would.
  const saveRef = useRef(save)
  useEffect(() => {
    saveRef.current = save
  })
  return (
    <div
      role="listitem"
      className={cn('flex items-start gap-2 bg-muted/40 px-3 py-1 text-sm')}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) saveRef.current()
      }}
    >
      <span className="mt-1 w-3 shrink-0 text-xs text-muted-foreground tabular-nums">{index + 1}</span>
      <MessageEditor
        content={content}
        placeholder=""
        ariaLabel={`Queued message ${index + 1}`}
        className="max-h-40 min-w-0 flex-1 py-0.5"
        onChange={() => {}}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return false
          e.preventDefault()
          cancel()
          return true
        }}
        onSubmit={save}
        onReady={(e) => (editor.current = e)}
      />
    </div>
  )
}
