import { useState } from 'react'

/**
 * A site view's name edited in place on its row (the + menu, the launcher, Project settings): the name selected, ↵ or
 * leaving the field keeps it, Esc drops it (`null`, as an unchanged or empty name). Nothing of it reaches the row (presses,
 * keys), so a menu around it neither picks the row nor jumps to another.
 */
export function SiteViewNameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const [draft, setDraft] = useState(name)
  const commit = () => onDone(draft.trim() && draft.trim() !== name ? draft.trim() : null)
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()
  return (
    <input
      autoFocus
      aria-label="View name"
      value={draft}
      spellCheck={false}
      maxLength={40}
      className="h-6 w-full min-w-0 rounded-sm bg-background px-1 text-sm ring-2 ring-ring outline-none"
      onPointerDown={stop}
      onPointerMove={stop}
      onPointerUp={stop}
      onMouseDown={stop}
      onClick={stop}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') {
          e.preventDefault()
          commit()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          onDone(null)
        }
      }}
    />
  )
}
