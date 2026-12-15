import { Fragment } from 'react'
import { CircleCheckIcon, XIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { ChatBadge } from '@/chat/ChatBadge'
import type { Recording } from '../shared'
import { recordingFacts } from './lib'

/**
 * The row a browser shows under its toolbar after Stop, while the recording waits in a message box: where it went,
 * what it holds, and the way to it in Captures. `chat` is named only when several chats are open; `compact` (a narrow
 * pane) keeps the words and the button short.
 */
export function RecordingSavedRow({
  recording,
  chat,
  compact,
  onView,
  onDismiss
}: {
  recording: Pick<Recording, 'video' | 'durationMs' | 'steps' | 'issues'>
  chat: { slot: number; name: string } | null
  compact: boolean
  onView: () => void
  onDismiss: () => void
}) {
  return (
    <div
      role="status"
      className="flex h-8 shrink-0 animate-in items-center gap-2 border-b bg-accent px-3 text-xs text-accent-foreground duration-150 fade-in slide-in-from-top-1 motion-reduce:animate-none"
    >
      <CircleCheckIcon className="size-3.5 shrink-0 text-success" />
      {compact ? (
        <span className="truncate">Recording attached</span>
      ) : chat ? (
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0">Recording attached to</span>
          <ChatBadge slot={chat.slot} />
          <span className="truncate">{chat.name}</span>
        </span>
      ) : (
        <span className="truncate">Recording attached to your next message</span>
      )}
      {!compact && (
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {recordingFacts(recording).map((fact, i) => (
            <Fragment key={fact.text}>
              {i > 0 && ' · '}
              <span className={fact.error ? 'text-destructive' : undefined}>{fact.text}</span>
            </Fragment>
          ))}
        </span>
      )}
      <Button variant="outline" size="xs" className="ml-auto" onClick={onView}>
        {compact ? 'View' : 'View in Captures'}
      </Button>
      <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={onDismiss}>
        <XIcon />
      </Button>
    </div>
  )
}
