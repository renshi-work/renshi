import { useState } from 'react'
import { FolderIcon, MessageSquareTextIcon } from 'lucide-react'
import { anchorLabel } from '../../files/renderer'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import { baseName } from '@/workspace/list-tab'
import type { ArtifactRef } from '../shared'

const SHOWN = 3

const ROW = 'border-t text-left outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset'

/**
 * With a sent message: the comments that went out with an artifact, as a card that stands for it. Its icon, title and
 * count on top, then each comment: its passage highlighted as in the document (two lines at most) and the user's words,
 * never cut. Past three they fold. Clicking a comment opens the artifact.
 */
export function ArtifactRefComments({ artifact: ref, onOpen }: { artifact: ArtifactRef; onOpen: () => void }) {
  const [all, setAll] = useState(false)
  const total = ref.comments.length
  if (!total) return null
  const shown = all ? ref.comments : ref.comments.slice(0, SHOWN)
  return (
    <div className="flex w-fit max-w-4/5 min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-card-foreground">
      <div className="flex min-w-0 items-center gap-1.5 px-3 py-2 text-xs font-medium">
        {ref.type === 'folder' ? <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" /> : <FileTypeIcon file={ref.path} className="size-3.5 shrink-0 text-muted-foreground" />}
        <span className="min-w-0 flex-1 truncate">{ref.title}</span>
        <span className="flex shrink-0 items-center gap-1 pl-1 font-normal text-muted-foreground" aria-label={`${total} comment${total === 1 ? '' : 's'}`}>
          <MessageSquareTextIcon className="size-3" />
          {total}
        </span>
      </div>
      {shown.map((c) => {
        // The header already names the document: a comment on all of it has no passage to show.
        const passage = c.anchor.type !== 'file' ? anchorLabel(c.anchor, baseName(c.file || ref.path)) : c.file ? `Whole file · ${c.file}` : null
        return (
          <button
            key={c.id}
            type="button"
            onClick={onOpen}
            aria-label={`Comment on ${ref.title}: ${passage ? `${passage}. ` : ''}${c.body}`}
            className={`${ROW} flex min-w-0 flex-col gap-1 px-3 py-2.5`}
          >
            {passage && (
              <span className="line-clamp-2 text-xs/5 wrap-anywhere text-foreground/70">
                <mark className="comment-highlight text-inherit">{passage}</mark>
              </span>
            )}
            <span className="text-sm wrap-anywhere whitespace-pre-wrap">{c.body}</span>
          </button>
        )
      })}
      {total > SHOWN && (
        <button type="button" onClick={() => setAll((v) => !v)} className={`${ROW} px-3 py-1.5 text-xs font-medium text-muted-foreground`}>
          {all ? 'Show fewer' : `Show all ${total}`}
        </button>
      )}
    </div>
  )
}
