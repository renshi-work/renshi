import { cn } from '@/lib/utils'

const SIZES = {
  /** An installation's page: as tall as its name and description. */
  xl: 'size-12 rounded-xl text-lg',
  /** Marketplace cards, the install dialog. */
  lg: 'size-10 rounded-lg text-base',
  /** Dialog titles, menus, the sidebar's views row. */
  md: 'size-5 rounded-md text-xs',
  /** The Settings sidebar, the app bar. */
  sm: 'size-4 rounded-sm text-xs',
  /** Session tabs. */
  xs: 'size-3.5 rounded-sm text-xs'
}

/**
 * An app's logo: its manifest's icon (a square image in its own colours), with the corners rounded;
 * without one, the app's initial on a quiet tile, so two apps without a logo still look different.
 * `muted` greys the icon out to sit among the interface's own icons (a session's workspace: the
 * launcher, the + menu, a pill not shown).
 */
export function AppLogo({
  icon,
  name,
  size = 'sm',
  muted,
  className
}: {
  icon?: string
  name: string
  size?: keyof typeof SIZES
  muted?: boolean
  className?: string
}) {
  if (icon) {
    return (
      <img
        src={icon}
        alt=""
        className={cn('shrink-0 object-cover', SIZES[size], muted && 'opacity-70 grayscale', className)}
      />
    )
  }
  return (
    <span
      aria-hidden
      className={cn('flex shrink-0 items-center justify-center bg-muted leading-none font-semibold text-muted-foreground uppercase', SIZES[size], className)}
    >
      {name.trim().charAt(0) || '·'}
    </span>
  )
}
