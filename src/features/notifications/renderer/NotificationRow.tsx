import type { MouseEvent } from 'react'
import { ArchiveIcon } from 'lucide-react'
import type { AppNotification, NotificationApp } from '../shared'
import { notificationsApps } from './apps'
import { NamedIcon } from '@/components/NamedIcon'
import { notificationAge } from './list'
import { cn } from '@/lib/utils'

/**
 * One notification in the list: the app's logo with a badge for the kind, what it is about, what happened and who
 * did it. Nothing to press on it: its options are under a right-click (the list's menu) and in the bar once open.
 */
export function NotificationRow({
  notification: n,
  app,
  icon,
  now,
  selected,
  menuOpen,
  marked = false,
  onPick
}: {
  notification: AppNotification
  app?: NotificationApp
  /** The app's logo. */
  icon?: string
  now: number
  selected: boolean
  /** Its options are showing. */
  menuOpen: boolean
  /** Archived ones say so (All). */
  marked?: boolean
  onPick: (e: MouseEvent) => void
}) {
  const { AppLogo } = notificationsApps()
  return (
    <button
      type="button"
      data-notification={n.id}
      aria-current={selected || undefined}
      className={cn(
        'flex w-full cursor-default items-center gap-3 border-b px-3 py-2.5 text-left outline-none',
        selected ? 'bg-accent' : 'hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        menuOpen && 'ring-1 ring-ring ring-inset'
      )}
      // Shift with a click selects rows, not the text between them.
      onMouseDown={(e) => e.shiftKey && e.preventDefault()}
      onClick={onPick}
    >
      <span className="relative shrink-0">
        <AppLogo icon={icon} name={app?.name ?? n.app} size="lg" className="size-7.5 rounded-md text-sm" />
        <span className="absolute -right-1.5 -bottom-1.5 flex size-4.5 items-center justify-center rounded-full border bg-card text-card-foreground">
          <NamedIcon name={app?.kinds.find((k) => k.id === n.kind)?.icon} className="size-2.5" />
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-1.5 text-sm">
          {!n.read && <span className="size-2 shrink-0 rounded-full bg-info" />}
          {!n.read && <span className="sr-only">Unread</span>}
          {n.key && <span className="shrink-0 font-mono text-xs text-muted-foreground">{n.key}</span>}
          <span className={cn('min-w-0 flex-1 truncate', n.read ? 'text-muted-foreground' : 'font-semibold')}>{n.title}</span>
          {marked && n.archived && (
            <>
              <ArchiveIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
              <span className="sr-only">Archived</span>
            </>
          )}
          <span className="shrink-0 pl-1 text-xs text-muted-foreground">{notificationAge(n.at, now)}</span>
        </span>
        <span className={cn('truncate text-xs', n.read && 'text-muted-foreground')}>{n.text}</span>
      </span>
    </button>
  )
}
