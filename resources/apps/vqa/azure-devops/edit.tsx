import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { cn, RichTextEditor, toast } from '@renshi/ui'
import { picture } from './data'
import { sayRefused } from './parts'
import type { RichText } from './types'

/**
 * Editing a work item in place, with no Save button: what is typed is saved a moment after the last key, and at once
 * when the field is left or the page goes (`useAutoSave`). A save says nothing; one Azure DevOps refuses is said on a
 * toast, with Try again.
 */

/** How long typing pauses before what was typed is saved. */
const PAUSE = 1000

/**
 * A draft of `value` that saves itself: `delay` after the last change, at once on `flush`, and when the field goes.
 * Saves go one after another. A failed one keeps the draft and says why on a toast, whose Try again (or the next `flush`)
 * tries it again. While the field is not being edited (`setEditing`) and nothing waits to be saved, the draft follows
 * `value` (a later revision of the work item).
 */
export function useAutoSave(value: string, save: (value: string) => Promise<void>, delay = PAUSE) {
  const [draft, setDraft] = useState(value)
  const pending = useRef<string | null>(null)
  const saved = useRef(value)
  const editing = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const queue = useRef(Promise.resolve())
  const latest = useRef(save)
  latest.current = save

  useEffect(() => {
    if (editing.current || pending.current !== null) return
    saved.current = value
    setDraft(value)
  }, [value])

  const flush = useCallback((): Promise<void> => {
    clearTimeout(timer.current)
    const next = pending.current
    if (next === null) return queue.current
    pending.current = null
    queue.current = queue.current.then(async () => {
      if (next === saved.current) return
      try {
        await latest.current(next)
        saved.current = next
      } catch (error) {
        // What was typed since stays the draft; else this one, for the next try.
        pending.current ??= next
        const e = sayRefused(error)
        toast.error(e.message, { description: e.description, action: { label: 'Try again', onClick: () => void flush() } })
      }
    })
    return queue.current
  }, [])

  // The page going (another work item, another tab) saves what is left.
  useEffect(() => () => void flush(), [flush])

  return {
    draft,
    flush,
    change: (next: string) => {
      setDraft(next)
      pending.current = next
      clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush(), delay)
    },
    setEditing: (on: boolean) => {
      editing.current = on
    }
  }
}

/** What a text field looks like until it is hovered or edited: the words alone, aligned with the text around. */
const QUIET =
  'w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 py-1 outline-none placeholder:text-muted-foreground hover:border-input focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'

/**
 * Text edited where it reads (a title, a field of the sidebar), saved by itself. One line unless `multiline`: Enter
 * leaves it (⌘↵ a multiline one), as Esc does. `onSave` throws (an AdoError) what it cannot save.
 */
export function InlineText({
  value,
  onSave,
  label,
  placeholder,
  multiline,
  numeric,
  className
}: {
  value: string
  onSave: (value: string) => Promise<void>
  label: string
  placeholder?: string
  multiline?: boolean
  numeric?: boolean
  className?: string
}) {
  const auto = useAutoSave(value, onSave)
  const leave = () => {
    auto.setEditing(false)
    void auto.flush()
  }
  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape' || (e.key === 'Enter' && (!multiline || e.metaKey || e.ctrlKey))) {
      e.preventDefault()
      e.currentTarget.blur()
    }
  }
  return (
    // As wide as the text around, plus the room its border and padding take.
    <div className="-mx-2 flex min-w-0 flex-col">
      <textarea
        aria-label={label}
        rows={1}
        value={auto.draft}
        placeholder={placeholder}
        inputMode={numeric ? 'decimal' : undefined}
        className={cn(QUIET, 'field-sizing-content resize-none wrap-break-word', className)}
        onFocus={() => auto.setEditing(true)}
        onChange={(e) => auto.change(multiline ? e.target.value : e.target.value.replace(/\r?\n/g, ' '))}
        onBlur={leave}
        onKeyDown={keys}
      />
    </div>
  )
}

/**
 * A rich text field (a description, repro steps): Renshi's Notes editor, always ready to type in, formatted as it reads
 * whether Azure DevOps keeps it as HTML or Markdown (the editor gives back the same). Saved by itself. Pictures are Azure
 * DevOps' attachments, fetched signed in; mentions keep who they name.
 */
export function RichField({
  title,
  text,
  markdown,
  placeholder,
  narrow,
  onSave
}: {
  title: string
  text?: RichText
  markdown: boolean
  placeholder: string
  /** A narrow page: the block handle without its +. */
  narrow: boolean
  /** The HTML, or the Markdown as the editor wrote it. */
  onSave: (value: string) => Promise<void>
}) {
  const value = !text ? '' : 'html' in text ? text.html : text.markdown.text
  const auto = useAutoSave(value, onSave)
  return (
    <section className="flex min-w-0 flex-col gap-1">
      <h3 className="font-medium text-muted-foreground">{title}</h3>
      <RichTextEditor
        value={value}
        format={markdown ? 'markdown' : 'html'}
        placeholder={placeholder}
        imageSrc={(src: string) => picture(src).catch(() => src)}
        linkAttributes={['data-vss-mention']}
        blockAdd={!narrow}
        onChange={auto.change}
        onBlur={() => void auto.flush()}
      />
    </section>
  )
}
