import { sessionActivity } from '../../../shared/chats'
import type { SessionMeta } from '../../../shared/core/sessions'
import { ActivityIcon } from '@/components/ActivityIcon'
import { cn } from '@/lib/utils'

/**
 * A session's status icon (the most urgent of its open chats', `sessionActivity`) in a fixed 16 px slot, so titles
 * line up whether there is one or not; its meaning for screen readers.
 */
export function SessionStatusIcon({ meta, className }: { meta: SessionMeta; className?: string }) {
  const activity = sessionActivity(meta)
  return (
    <span className={cn('flex size-4 shrink-0 items-center justify-center', className)}>
      <ActivityIcon activity={activity} label />
    </span>
  )
}
