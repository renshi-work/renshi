import { useEffect, useId, useRef, useState, type SyntheticEvent } from 'react'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { wentElsewhere } from './name-field'

/** What a name field edits: a tree row's name or the page header's (`FileHeader`), for a rename or a new entry. */
export interface NameEditing {
  /** Tells one field from the next, so a new one starts again. */
  key: string
  initial: string
  /** The field's accessible name ("Rename plan.md", "New file name"). */
  label: string
  /** What is selected as it opens (`nameSelection`); all of it when left out. */
  select?: [number, number]
  /** Why the (trimmed) value cannot be taken, shown under the field; '' keeps Enter off with no message, null lets it go. Left out: anything goes. */
  validate?: (value: string) => string | null
  /**
   * Takes the trimmed value and closes the field once it worked; a rejection shows under the field, the text kept.
   * `elsewhere` (here and in `onCancel`): it was left for another row or control (`wentElsewhere`), which keeps the keyboard.
   */
  submit: (value: string, elsewhere: boolean) => Promise<unknown>
  onCancel: (elsewhere: boolean) => void
}

/** Events that would reach the row or the tree around the field (activating, dragging, type-ahead, the row's menu). */
const stop = (e: SyntheticEvent) => e.stopPropagation()

/**
 * A name typed in place (a row of the Files or Artifacts tree, the open file's header): Enter takes it when `validate`
 * lets it, Esc cancels, leaving it takes a valid change and cancels anything else. Read-only while `submit` runs. The
 * reason a name is refused shows under it, or goes to `onMessage` where there is no room under it (the header).
 */
export function NameField({
  editing,
  onMessage,
  onChange,
  className
}: {
  editing: NameEditing
  onMessage?: (message: string | null) => void
  /** What is typed, as it is typed (a new file's icon follows its extension). */
  onChange?: (value: string) => void
  className?: string
}) {
  const { initial, label, select, validate, submit, onCancel } = editing
  const [value, setValue] = useState(initial)
  const [failed, setFailed] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // Ended (taken or cancelled): what comes after (a blur as it goes) does nothing.
  const done = useRef(false)
  // A press or a key since the field opened: a blur after one is the user leaving.
  const userMoved = useRef(false)
  const messageId = useId()
  const name = value.trim()
  const invalid = validate ? validate(name) : name ? null : ''
  const message = invalid || failed || null

  useEffect(() => onMessage?.(message), [message, onMessage])
  useEffect(() => () => onMessage?.(null), [onMessage])

  useEffect(() => {
    let frame = 0
    // A menu it was opened from holds the keyboard until it is gone: the field takes it as soon as it can.
    const take = () => {
      const field = input.current
      field?.focus()
      if (field && document.activeElement === field) field.setSelectionRange(...(select ?? [0, field.value.length]))
      else if (!userMoved.current) frame = requestAnimationFrame(take)
    }
    frame = requestAnimationFrame(take)
    const moved = (e: Event) => {
      if (e.target !== input.current) userMoved.current = true
    }
    window.addEventListener('pointerdown', moved, true)
    window.addEventListener('keydown', moved, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointerdown', moved, true)
      window.removeEventListener('keydown', moved, true)
    }
    // Once, as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const cancel = (elsewhere = false) => {
    if (done.current) return
    done.current = true
    onCancel(elsewhere)
  }
  const take = async (elsewhere = false) => {
    if (busy || done.current) return
    if (invalid !== null) {
      // Nothing changed: Enter just closes it.
      if (value === initial) cancel()
      return
    }
    setBusy(true)
    try {
      await submit(name, elsewhere)
      done.current = true
    } catch (err) {
      setFailed(errorMessage(err))
      setBusy(false)
      input.current?.focus()
    }
  }

  return (
    <span className={cn('flex min-w-0 flex-1 flex-col gap-1', className)}>
      <input
        ref={input}
        value={value}
        aria-label={label}
        aria-invalid={!!message}
        aria-describedby={message ? messageId : undefined}
        readOnly={busy}
        spellCheck={false}
        autoComplete="off"
        className={cn(
          'h-5 w-full min-w-0 rounded-sm bg-background px-1 text-2sm text-foreground ring-2 outline-hidden',
          message ? 'ring-destructive' : 'ring-ring'
        )}
        onChange={(e) => {
          setValue(e.target.value)
          setFailed('')
          onChange?.(e.target.value)
        }}
        onKeyDown={(e) => {
          stop(e)
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') {
            e.preventDefault()
            void take()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            cancel()
          }
        }}
        onBlur={(e) => {
          if (done.current || busy) return
          if (!userMoved.current && document.hasFocus()) {
            requestAnimationFrame(() => input.current?.focus())
            return
          }
          const elsewhere = wentElsewhere(e.relatedTarget)
          if (invalid === null && value !== initial && !failed) void take(elsewhere)
          else cancel(elsewhere)
        }}
        onClick={stop}
        onDoubleClick={stop}
        onPointerDown={stop}
        onContextMenu={stop}
        onDragStart={(e) => {
          e.preventDefault()
          stop(e)
        }}
      />
      {message && !onMessage && (
        <span id={messageId} role="alert" className="text-xs whitespace-normal text-destructive">
          {message}
        </span>
      )}
      {message && onMessage && (
        <span id={messageId} className="sr-only">
          {message}
        </span>
      )}
    </span>
  )
}
