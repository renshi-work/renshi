import { ChevronRightIcon, KeyRoundIcon, MessageCircleQuestionIcon, ShieldQuestionIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import type { ChatMeta } from '../../../shared/core/sessions'
import type { PermissionRequest } from '../../../shared/core/transcript'
import { Button } from '@renshi/design/components/button'
import { ChatBadge } from '@/chat/ChatBadge'
import { cn } from '@/lib/utils'

/** A chat of the session waiting on the user, with the request it is blocked on. */
export interface WaitingChat {
  chat: ChatMeta
  request: PermissionRequest
}

/**
 * Another chat of the session waits on the user: a slim amber row naming it, "project / chat" (the icon tells a
 * question or a key the agent needs from a permission), with Review opening it. Sits above the composer; it never steals focus and never opens
 * anything over the native page view.
 */
export function ApprovalElsewherePill({
  waiting,
  project,
  onReview,
  className
}: {
  waiting: WaitingChat[]
  /** The session's project, named before the chat. */
  project: string
  onReview: (chatId: ChatId) => void
  /** Above the composer it is a rounded card in the message column instead of a full-width row. */
  className?: string
}) {
  if (!waiting.length) return null
  const [first] = waiting
  const one = waiting.length === 1
  const Icon = one && first.request.appKey ? KeyRoundIcon : one && first.request.questions ? MessageCircleQuestionIcon : ShieldQuestionIcon
  const label = first.request.appKey ? 'Needs a key' : first.request.questions ? 'Asks a question' : 'Needs your approval'
  return (
    <div className={cn('flex shrink-0 items-center gap-2 border-y bg-warning/10 px-3 py-1 text-xs', className)} role="status">
      <Icon className="size-3.5 shrink-0 text-warning" aria-label={label} />
      {waiting.length === 1 ? (
        <>
          <ChatBadge slot={first.chat.slot} />
          <span className="min-w-0 flex-1 truncate">
            <span className="text-muted-foreground">{project} / </span>
            <span className="font-medium">{first.chat.name}</span>
          </span>
        </>
      ) : (
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium">{waiting.length} chats</span>
          <span className="text-muted-foreground"> are waiting for you</span>
        </span>
      )}
      <Button variant="ghost" size="xs" className="shrink-0" title={`Open ${first.chat.name}`} onClick={() => onReview(first.chat.id)}>
        Review
        <ChevronRightIcon data-icon="inline-end" />
      </Button>
    </div>
  )
}
