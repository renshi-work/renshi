import { useState } from 'react'
import type { ArtifactRef } from '../shared'
import { Button } from '@renshi/design/components/button'
import { anchorLabel } from './lib'

const SHOWN = 3

/**
 * Under a sent message: the comments that went out with an artifact, as a compact quoted list
 * (anchor, text), collapsed past three. Clicking a row opens the artifact.
 */
export function ArtifactRefComments({ artifact: ref, onOpen }: { artifact: ArtifactRef; onOpen: () => void }) {
  const [all, setAll] = useState(false)
  if (!ref.comments.length) return null
  const shown = all ? ref.comments : ref.comments.slice(0, SHOWN)
  return (
    <div className="flex w-full max-w-md min-w-0 flex-col gap-1 rounded-lg border bg-card/60 px-3 py-2 text-xs">
      <span className="font-medium wrap-break-word">
        {ref.comments.length} comment{ref.comments.length === 1 ? '' : 's'} · <span className="text-muted-foreground">{ref.title}</span>
      </span>
      {shown.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={onOpen}
          className="flex flex-col gap-0.5 rounded-sm text-left outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <span className="truncate border-l-2 border-warning/60 pl-2 font-mono text-muted-foreground">{anchorLabel(c)}</span>
          <span className="line-clamp-2 pl-2.5">{c.body}</span>
        </button>
      ))}
      {ref.comments.length > SHOWN && (
        <Button variant="link" size="xs" className="h-auto self-start p-0" onClick={() => setAll((v) => !v)}>
          {all ? 'Show fewer' : `Show all ${ref.comments.length}`}
        </Button>
      )}
    </div>
  )
}
