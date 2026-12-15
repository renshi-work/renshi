import { cn } from '@/lib/utils'

const SIZES = {
  /** The session card's, as `ProjectAvatar`'s. */
  sm: 'size-4 rounded-sm',
  /** The project chip's and its menu's. */
  md: 'size-5 rounded-md'
}

/** Where a project's letters go, for a session in No project: an empty dashed square of the avatar's size. */
export function NoProjectMark({ size = 'sm', className }: { size?: 'sm' | 'md'; className?: string }) {
  return <span aria-hidden className={cn('inline-block shrink-0 border border-dashed border-muted-foreground', SIZES[size], className)} />
}
