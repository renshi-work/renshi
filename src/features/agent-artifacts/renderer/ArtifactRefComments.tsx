import { useState } from 'react'
import type { ArtifactRef } from '../shared'
import { Button } from '@renshi/design/components/button'
import { CommentQuote } from '@/components/CommentQuote'
import { anchorLabel } from './lib'

const SHOWN = 3

/**
 * Under a sent message's bubble: the comments that went out with an artifact, each its passage (`CommentQuote`) and
 * its words, collapsed past three. No frame or header: the pill already says the title and the count; `labeled` (the
 * message carries comments on several artifacts) puts the title above. Clicking a row opens the artifact.
 */
export function ArtifactRefComments({ artifact: ref, labeled, onOpen }: { artifact: ArtifactRef; labeled: boolean; onOpen: () => void }) {
  const [all, setAll] = useState(false)
  if (!ref.comments.length) return null
  const shown = all ? ref.comments : ref.comments.slice(0, SHOWN)
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      {labeled && <span className="truncate px-2 text-xs text-muted-foreground">{ref.title}</span>}
      {shown.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={onOpen}
          className="flex min-w-0 flex-col gap-0.5 rounded-md px-2 py-1 text-left outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <CommentQuote quote={anchorLabel(c)} />
          <span className="line-clamp-2 text-sm wrap-break-word">{c.body}</span>
        </button>
      ))}
      {ref.comments.length > SHOWN && (
        <Button variant="link" size="xs" className="h-auto self-start px-2 py-0" onClick={() => setAll((v) => !v)}>
          {all ? 'Show fewer' : `Show all ${ref.comments.length}`}
        </Button>
      )}
    </div>
  )
}
