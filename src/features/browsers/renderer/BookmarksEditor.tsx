import { useState } from 'react'
import { EllipsisIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { bookmarksOf } from '../shared'
import type { BookmarkOwner } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Input } from '@renshi/design/components/input'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { DraftInput } from '@/settings/DraftInput'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'

/** A settings change, as `applySettings` takes it. */
type SettingsAction = Parameters<typeof applySettings>[0]

/**
 * The bookmarks of an identity (Settings → Browser → the identity) or of the Private browsers (Settings → Browser), on a
 * fixed column grid: name, URL and description (what the agent reads) edited in place and saved on blur or Enter, ⋯ for
 * Delete; "Add bookmark" adds a row.
 */
export function BookmarksEditor({ owner }: { owner: BookmarkOwner }) {
  const settings = useSettings()
  const bookmarks = bookmarksOf(settings, owner)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const apply = (action: SettingsAction) => {
    setError('')
    return applySettings(action).catch((err) => {
      setError(errorMessage(err))
      throw err
    })
  }
  const set = (id: string, patch: { name?: string; url?: string; description?: string }) =>
    void apply({ type: 'bookmark.set', owner, bookmark: { id, ...patch } }).catch(() => {})

  return (
    <>
      {bookmarks.length > 0 && (
        <div className="flex flex-col gap-2">
          {bookmarks.map((b) => (
            <div key={b.id} className="flex items-center gap-3 text-sm">
              <DraftInput key={`name-${b.name}`} mono={false} className="w-36 shrink-0" aria-label="Bookmark name" value={b.name} placeholder="Name" onCommit={(name) => set(b.id, { name })} />
              <DraftInput key={`url-${b.url}`} className="w-56 shrink-0" aria-label={`${b.name} URL`} value={b.url} placeholder="https://" onCommit={(url) => set(b.id, { url })} />
              <DraftInput
                key={`description-${b.description ?? ''}`}
                mono={false}
                className="w-auto min-w-0 flex-1"
                aria-label={`What ${b.name} is`}
                value={b.description ?? ''}
                placeholder="What the page is"
                onCommit={(description) => set(b.id, { description })}
              />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label={`${b.name} actions`}>
                    <EllipsisIcon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-40">
                  <DropdownMenuGroup>
                    <DropdownMenuItem variant="destructive" onSelect={() => void apply({ type: 'bookmark.remove', owner, id: b.id }).catch(() => {})}>
                      <Trash2Icon />
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ))}
        </div>
      )}
      {adding && (
        <div className="flex items-center gap-3 text-sm">
          <NewBookmarkUrl
            onCommit={(url) => {
              setAdding(false)
              if (url) void apply({ type: 'bookmark.set', owner, bookmark: { url } }).catch(() => {})
            }}
          />
        </div>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      {!adding && (
        <div>
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <PlusIcon data-icon="inline-start" />
            Add bookmark
          </Button>
        </div>
      )}
    </>
  )
}

/** The new bookmark's address: Enter or leaving the field adds it (named after its site), Esc gives up. */
function NewBookmarkUrl({ onCommit }: { onCommit: (url: string) => void }) {
  const [draft, setDraft] = useState('')
  return (
    <Input
      autoFocus
      aria-label="New bookmark URL"
      placeholder="https://"
      spellCheck={false}
      variant="mono"
      className="w-80"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => onCommit(draft.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        else if (e.key === 'Escape') onCommit('')
      }}
    />
  )
}
