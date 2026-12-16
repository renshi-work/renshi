import { useState } from 'react'

/**
 * A browser's name edited in place on its pill: starts from the name it was given, ↵ or leaving the field saves
 * ('' : no name, its tab shows `browserLabel`'s again), Esc cancels. Nothing of it reaches the pill (presses, keys).
 */
export function BrowserNameField({ label, givenName, onDone }: { label: string; givenName?: string; onDone: (name: string | null) => void }) {
  const [draft, setDraft] = useState(givenName ?? '')
  const commit = () => onDone(draft.trim() !== (givenName ?? '') ? draft.trim() : null)
  return (
    <input
      autoFocus
      aria-label="Browser name"
      value={draft}
      placeholder={label}
      spellCheck={false}
      maxLength={40}
      className="h-5 w-28 min-w-0 rounded-sm bg-background px-1 text-xs ring-1 ring-ring outline-none"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onAuxClick={(e) => e.stopPropagation()}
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
