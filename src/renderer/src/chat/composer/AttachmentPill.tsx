import { createContext, useContext, useState, type KeyboardEvent } from 'react'
import { XIcon } from 'lucide-react'
import type { Attachable } from '../../../../shared/attachables'
import type { ChatId } from '../../../../shared/core/ids'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@renshi/design/components/hover-card'
import { Spinner } from '@renshi/design/components/spinner'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import { useArtifactImage } from '@/hooks/use-artifact-image'
import { attachableProblems, attachableThumbnail, attachableTitle, attachableWithheld, rendererKind, withholds } from '@/attachables'
import { cn } from '@/lib/utils'
import { useArrived } from './arrivals'

/** What a pill stands for: an artifact of the session. */
export type PillTarget = { artifact: Attachable }

/**
 * What the pills of one message field or sent message need, given by the composer and
 * `UserMessage` (node views render inside the editor, under this context).
 */
export interface AttachmentPillContextValue {
  sessionId: string
  /** The chat whose message field or messages these are. */
  chatId?: ChatId
  find: (id: string) => PillTarget | undefined
  /** Whether a pill with this id pasted into the field stays a pill (else it reads `[title]`); default: `find` knows it. */
  pastable?: (id: string) => boolean
  /** Shows it: an upload in its preview, an artifact in its workspace tab, a reply's comment for editing (by `element`, the pill). */
  open?: (id: string, element: HTMLElement) => void
  /** The pill whose comment is being edited beside it: it shows no hover card meanwhile. */
  editing?: string
  /** A pasted text in the composer: back into the message box at its place. */
  insertText?: (id: string) => void
  /** The comments on an artifact or a project file saved but not sent yet. */
  pendingComments?: (attachable: Attachable) => number
}

export const AttachmentPillContext = createContext<AttachmentPillContextValue>({ sessionId: '', find: () => undefined })

/**
 * An attachment inside the words of a message, sized for a line of text: a tiny thumbnail or
 * icon and the name. Hovering shows the details (the picture, "Insert as text"); clicking shows
 * it. In the composer it has a × on hover and while selected; a pending one (being copied in)
 * shows a spinner.
 */
export function AttachmentPill({
  sessionId,
  target,
  title: fallbackTitle,
  pending,
  selected,
  pendingComments,
  onOpen,
  onRemove,
  onInsertText,
  noDetails
}: {
  sessionId: string
  target?: PillTarget
  /** Its name when it was put there, shown while pending or once it is gone. */
  title: string
  pending?: boolean
  selected?: boolean
  pendingComments?: number
  /** `element`: the pill (a reply's comment is edited beside it). */
  onOpen?: (element: HTMLElement) => void
  /** No hover card (its comment is being edited beside it). */
  noDetails?: boolean
  /** In the composer. */
  onRemove?: () => void
  onInsertText?: () => void
}) {
  const artifact = target?.artifact
  const kind = artifact && rendererKind(artifact)
  const { chatId } = useContext(AttachmentPillContext)
  // A kind's own picture (an uploaded image, at any size), else its thumbnail as a data URL.
  const served = artifact && kind?.pill.image ? kind.pill.image(artifact, sessionId) : null
  const dataImage = useArtifactImage(sessionId, artifact && !kind?.pill.image ? artifact.id : '', artifact && !kind?.pill.image ? attachableThumbnail(artifact) : undefined)
  const thumbnail = kind?.pill.image ? served : dataImage
  // Left out of the message (an upload too large): struck through and saying why; such kinds show no error dot.
  const problem = artifact && attachableWithheld(artifact)
  const comments = artifact && kind?.pill.count ? kind.pill.count(artifact, pendingComments ?? 0) : 0
  const errors = artifact && !withholds(artifact) ? attachableProblems(artifact) : 0
  const title = artifact ? attachableTitle(artifact) : fallbackTitle || 'Attachment'
  const gone = !pending && !target
  // Just landed in the message box (a recording at Stop): ringed for a moment, as when selected.
  const arrived = useArrived(artifact?.id) && !!onRemove
  const [detailsOpen, setDetailsOpen] = useState(false)
  // While its comment is edited the card stays shut, and does not come back when the editing ends.
  if (noDetails && detailsOpen) setDetailsOpen(false)
  const Icon = kind?.pill.Icon
  const Label = kind?.pill.Label

  const icon = pending ? (
    <Spinner className="size-3" />
  ) : thumbnail ? (
    <img src={thumbnail} alt="" className="size-full object-cover object-top" />
  ) : artifact && Icon ? (
    <Icon attachable={artifact} className="size-3" />
  ) : (
    <FileTypeIcon file={title} className="size-3" />
  )

  const pill = (
    <span
      role="button"
      data-slot="attachment-pill"
      // Found again by its artifact when the field it was in re-renders it (a queued message closing its editor).
      data-artifact-pill={artifact?.id}
      tabIndex={onRemove ? -1 : 0}
      aria-label={problem ? `${title}, ${problem}` : title}
      className={cn(
        'group/pill inline-flex h-5 max-w-48 min-w-0 cursor-pointer items-center gap-1 rounded-md border bg-muted/50 pr-1 pl-0.5 align-middle text-xs leading-none text-foreground outline-none select-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50',
        'transition-[box-shadow,border-color,background-color] duration-300 motion-reduce:transition-none',
        (selected || arrived) && 'border-ring/70 bg-muted ring-2 ring-ring/30',
        problem && 'border-destructive/40 bg-destructive/10 text-destructive',
        gone && 'text-muted-foreground'
      )}
      onClick={(e) => onOpen?.(e.currentTarget)}
      onKeyDown={(e: KeyboardEvent<HTMLElement>) => {
        if (e.key === 'Enter' && !onRemove) onOpen?.(e.currentTarget)
      }}
    >
      <span className="flex size-4 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-muted text-muted-foreground">{icon}</span>
      <span className="truncate">
        {comments > 0 && <span className="text-muted-foreground">{comments} · </span>}
        {artifact && Label ? (
          <Label attachable={artifact} />
        ) : (
          <span className={cn((problem || gone) && 'line-through')}>{title}</span>
        )}
        {problem && ` · ${problem}`}
      </span>
      {errors > 0 && <span className="size-1.5 shrink-0 rounded-full bg-destructive" aria-hidden />}
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove ${title} from this message`}
          className={cn(
            '-mr-0.5 hidden size-3.5 shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none group-hover/pill:flex hover:bg-accent hover:text-foreground focus-visible:flex',
            selected && 'flex'
          )}
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
        >
          <XIcon className="size-3" />
        </button>
      )}
    </span>
  )

  if (!artifact) return pill
  return (
    // Controlled so `noDetails` closes it without unmounting the pill (the edit popover is anchored to it).
    <HoverCard openDelay={300} closeDelay={100} open={detailsOpen && !noDetails} onOpenChange={setDetailsOpen}>
      <HoverCardTrigger asChild>{pill}</HoverCardTrigger>
      <HoverCardContent side="top" sideOffset={6} className="flex w-auto max-w-xs p-1.5">
        <div className="flex min-w-0 flex-col items-start gap-1.5 text-xs">
          {kind && (
            <kind.pill.Details
              attachable={artifact}
              kind={kind}
              sessionId={sessionId}
              chatId={chatId}
              thumbnail={thumbnail}
              problems={attachableProblems(artifact)}
              pendingComments={pendingComments}
              unsent={!!onRemove}
              onInsertText={onInsertText}
            />
          )}
        </div>
      </HoverCardContent>
    </HoverCard>
  )
}
