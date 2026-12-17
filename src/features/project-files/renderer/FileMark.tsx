import { MessageSquareTextIcon } from 'lucide-react'
import type { GitFileStatus } from '../../changes/shared'
import { STATUS_LETTER } from '../../changes/renderer'
import { cn } from '@/lib/utils'
import { commentWords, STATUS_WORDS, type FileMark, type FolderMark } from './file-marks'

/** The git letter's colour as small text on the list: readable on white, unlike `STATUS_TONE`'s. */
const TONE: Record<GitFileStatus, string> = {
  modified: 'text-warning-text',
  added: 'text-success-text',
  untracked: 'text-success-text',
  renamed: 'text-info',
  deleted: 'text-destructive',
  conflicted: 'text-destructive'
}

/** The one mark at the end of a row of the Files tree: a file's (`fileMark`), or a closed folder's (`folderMarks`). */
export function FileMarkView({ mark }: { mark: FileMark | FolderMark | null | undefined }) {
  switch (mark?.kind) {
    case 'writing':
      return <span role="img" aria-label="The agent is writing" className="size-1.5 shrink-0 animate-pulse rounded-full bg-agent" />
    case 'unsaved':
      return <span role="img" aria-label="Unsaved" className="size-1.75 shrink-0 rounded-full bg-foreground" />
    case 'comments':
      return (
        <span role="img" aria-label={commentWords(mark.count)} className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums">
          <MessageSquareTextIcon className="size-3" />
          {mark.count}
        </span>
      )
    case 'git':
      return (
        <span role="img" aria-label={STATUS_WORDS[mark.status]} className={cn('w-2.5 shrink-0 text-center font-mono text-xs font-semibold', TONE[mark.status])}>
          {STATUS_LETTER[mark.status]}
        </span>
      )
    case 'changes':
      // eslint-disable-next-line shadcn/no-arbitrary-values -- A 7 px ring: 1 px is faint beside the solid dot, 2 px fills it.
      return <span role="img" aria-label="Changes inside" className="size-1.75 shrink-0 rounded-full border-[1.5px] border-muted-foreground" />
    default:
      return null
  }
}
