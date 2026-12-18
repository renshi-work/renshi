import { chatColor, useChatColors } from '@/chat/chats'
import { cn } from '@/lib/utils'

/**
 * A chat's number: a rounded square for one digit, wider for more (it never reads as a status dot). In its colour only while several chats
 * drive browsers in the session (`ChatColorsContext`), where the colour tells them apart; neutral otherwise.
 * `onPrimary`: it sits on a primary button, where the neutral look takes the button's foreground.
 */
export function ChatBadge({ slot, onPrimary, className }: { slot: number; onPrimary?: boolean; className?: string }) {
  const colored = useChatColors()
  const neutral = onPrimary ? 'bg-primary-foreground/15 text-primary-foreground' : 'bg-foreground/10 text-foreground'
  return (
    <span
      aria-hidden
      className={cn(
        'flex h-4 min-w-4 shrink-0 items-center justify-center rounded-sm px-1 text-xs leading-none font-semibold tabular-nums',
        colored ? cn('text-chat-foreground', chatColor(slot), onPrimary && 'ring-1 ring-primary-foreground/40') : neutral,
        className
      )}
    >
      {slot}
    </span>
  )
}
