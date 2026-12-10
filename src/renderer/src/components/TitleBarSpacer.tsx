import { useWindowControlsOverlay } from '@/hooks/use-window-controls-overlay'
import { cn } from '@/lib/utils'

/**
 * Keeps a header's right end clear of the window controls Windows and Linux draw over the
 * top-right corner. Goes last in a header row that reaches the window's right edge; renders
 * nothing on macOS (its traffic lights are on the left) and in full screen.
 */
export function TitleBarSpacer({ className }: { className?: string }) {
  const overlay = useWindowControlsOverlay()
  if (!overlay) return null
  return <div aria-hidden className={cn('titlebar-spacer shrink-0 self-stretch', className)} />
}
