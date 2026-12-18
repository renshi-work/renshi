import { PuzzleIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/** An extension's icon (a data URL main read from its files or its action), else the puzzle; `off`: greyed. */
export function ExtensionIcon({ icon, off, className }: { icon?: string; off?: boolean; className?: string }) {
  if (!icon) return <PuzzleIcon aria-hidden className={cn('size-4 shrink-0 text-muted-foreground', className)} />
  return <img src={icon} alt="" aria-hidden draggable={false} className={cn('size-4 shrink-0 object-contain', off && 'opacity-50 grayscale', className)} />
}
