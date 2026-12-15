import { Kbd } from '@renshi/design/components/kbd'
import { shortcutLabel } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'

/**
 * A key shown on the thing it reaches while ⌘ (Ctrl off macOS) is held (`useKeyHints`): ⌘1…⌘9 on the session cards.
 * 16 px high, the sidebar's tint; hidden from screen readers, whose control carries
 * `aria-keyshortcuts` instead.
 */
export function KeyHint({ keys, className }: { keys: string; className?: string }) {
  return (
    <Kbd aria-hidden className={cn('h-4 min-w-4 bg-foreground/10', className)}>
      {shortcutLabel(keys)}
    </Kbd>
  )
}
