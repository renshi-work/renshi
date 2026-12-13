import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Button, cn, RichTextEditor, toast } from '@renshi/ui'
import { picture } from './data'
import { asAdoError, sayRefused } from './parts'
import type { AdoError, RichText } from './types'

/**
 * Editing a work item in place, with no Save button: what is typed is saved a moment after the last key, and at once
 * when the field is left or the page goes (`useAutoSave`). Each field says whether it is saving, or why it could not.
 */

export type Saving = { state: 'idle' | 'saving' | 'saved' } | { state: 'failed'; error: AdoError }

/** How long typing pauses before what was typed is saved. */
const PAUSE = 1000
/** How long "Saved" stays. */
const SAID = 2000

/**
 * A draft of `value` that saves itself: `delay` after the last change, at once on `flush`, and when the field goes.
 * Saves go one after another. A failed one keeps the draft, says why, and `flush` tries it again. While the field is not
 * being edited (`setEditing`) and nothing waits to be saved, the draft follows `value` (a later revision of the work item).
 */
export function useAutoSave(value: string, save: (value: string) => Promise<void>, delay = PAUSE) {
  const [draft, setDraft] = useState(value)
  const [saving, setSaving] = useState<Saving>({ state: 'idle' })
  const pending = useRef<string | null>(null)
  const saved = useRef(value)
  const editing = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const said = useRef<ReturnType<typeof setTimeout>>(undefined)
  const queue = useRef(Promise.resolve())
  const latest = useRef(save)
  latest.current = save

  useEffect(() => {
    if (editing.current || pending.current !== null) return
    saved.current = value
    setDraft(value)
  }, [value])

  const flush = useCallback(() => {
    clearTimeout(timer.current)
    const next = pending.current
    if (next === null) return queue.current
    pending.current = null
    queue.current = queue.current.then(async () => {
      if (next === saved.current) return setSaving({ state: 'idle' })
      clearTimeout(said.current)
      setSaving({ state: 'saving' })
      try {
        await latest.current(next)
        saved.current = next
        if (pending.current !== null) return
        setSaving({ state: 'saved' })
        said.current = setTimeout(() => setSaving({ state: 'idle' }), SAID)
      } catch (error) {
        // What was typed since stays the draft; else this one, for the next try.
        pending.current ??= next
        setSaving({ state: 'failed', error: asAdoError(error) })
        const e = sayRefused(error)
        toast.error(e.message, { description: e.description })
      }
    })
    return queue.current
  }, [])

  // The page going (another work item, another tab) saves what is left.
  useEffect(() => () => void flush(), [flush])

  return {
    draft,
    saving,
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

/** Where a field's save is: nothing while all is saved, then "Saved" a moment; Try again when Azure DevOps refused it. */
export function SaveState({ saving, onRetry, className }: { saving: Saving; onRetry: () => void; className?: string }) {
  if (saving.state === 'idle') return null
  if (saving.state !== 'failed') return <span className={cn('shrink-0 text-muted-foreground', className)}>{saving.state === 'saving' ? 'Saving…' : 'Saved'}</span>
  return (
    <span className={cn('flex shrink-0 items-center gap-1 text-destructive', className)} title={[saving.error.message, ...saving.error.said].join(' ')}>
      Not saved
      <Button size="xs" variant="ghost" className="text-sm" onClick={onRetry}>
        Try again
      </Button>
    </span>
  )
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
    <div className="-mx-2 flex min-w-0 flex-col gap-0.5">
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
      <SaveState saving={auto.saving} onRetry={() => void auto.flush()} className="px-2" />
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
  onSave
}: {
  title: string
  text?: RichText
  markdown: boolean
  placeholder: string
  /** The HTML, or the Markdown as the editor wrote it. */
  onSave: (value: string) => Promise<void>
}) {
  const value = !text ? '' : 'html' in text ? text.html : text.markdown.text
  const auto = useAutoSave(value, onSave)
  return (
    <section className="flex min-w-0 flex-col gap-1">
      <div className="flex min-h-6 items-center gap-2">
        <h3 className="font-medium text-muted-foreground">{title}</h3>
        <SaveState saving={auto.saving} onRetry={() => void auto.flush()} className="ml-auto" />
      </div>
      <RichTextEditor
        value={value}
        format={markdown ? 'markdown' : 'html'}
        placeholder={placeholder}
        imageSrc={(src: string) => picture(src).catch(() => src)}
        linkAttributes={['data-vss-mention']}
        onChange={auto.change}
        onBlur={() => void auto.flush()}
      />
    </section>
  )
}
