import { useEffect, useRef, useState } from 'react'
import type { Bookmark, BookmarkOwner } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Field, FieldGroup, FieldLabel } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { Textarea } from '@renshi/design/components/textarea'
import { applySettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'

/**
 * A bookmark's card (in a popover under the star or the bar's bookmark): name, address and description (what the
 * agent reads), Delete and Done. Changes are saved on Done, Enter in a field, or when the card closes (`onDone`).
 */
export function BookmarkCard({ owner, bookmark, onDone }: { owner: BookmarkOwner; bookmark: Bookmark; onDone: () => void }) {
  const [name, setName] = useState(bookmark.name)
  const [url, setUrl] = useState(bookmark.url)
  const [description, setDescription] = useState(bookmark.description ?? '')
  const [error, setError] = useState('')
  const unchanged = name === bookmark.name && url === bookmark.url && description === (bookmark.description ?? '')
  // Closed by a click elsewhere or Esc: what was typed is kept (unless the card was already saved or the bookmark deleted).
  const pending = useRef<(() => void) | null>(null)
  const done = useRef(false)
  useEffect(() => {
    pending.current = unchanged ? null : () => void applySettings({ type: 'bookmark.set', owner, bookmark: { id: bookmark.id, name, url, description } }).catch(() => {})
  })
  useEffect(() => () => void (!done.current && pending.current?.()), [])
  const save = async () => {
    setError('')
    try {
      if (!unchanged) await applySettings({ type: 'bookmark.set', owner, bookmark: { id: bookmark.id, name, url, description } })
      done.current = true
      onDone()
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  const remove = async () => {
    done.current = true
    try {
      await applySettings({ type: 'bookmark.remove', owner, id: bookmark.id })
      onDone()
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <FieldGroup className="gap-3">
        <Field className="gap-1.5">
          <FieldLabel htmlFor="bookmark-name">Name</FieldLabel>
          <Input id="bookmark-name" autoFocus value={name} maxLength={80} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field className="gap-1.5">
          <FieldLabel htmlFor="bookmark-url">URL</FieldLabel>
          <Input id="bookmark-url" className="font-mono text-xs" spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} />
        </Field>
        <Field className="gap-1.5">
          <FieldLabel htmlFor="bookmark-description">Description</FieldLabel>
          <Textarea
            id="bookmark-description"
            rows={3}
            className="min-h-16 resize-none text-sm"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void save()
              }
            }}
          />
        </Field>
      </FieldGroup>
      {error && <p className="text-xs text-destructive">{error}</p>}
      <div className="flex items-center justify-between">
        <Button type="button" variant="ghost" size="sm" className="-ml-2 text-destructive hover:text-destructive" onClick={() => void remove()}>
          Delete
        </Button>
        <Button type="submit" size="sm">
          Done
        </Button>
      </div>
    </form>
  )
}
