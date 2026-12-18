import { ArchiveIcon, ArchiveRestoreIcon, ArrowLeftIcon, BellIcon, MailIcon, MailOpenIcon, MoreHorizontalIcon, PaperclipIcon, PlayIcon, Trash2Icon } from 'lucide-react'
import { ATTACH_TO_CHAT, START_SESSION, type AppNotification, type NotificationApp } from '../shared'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { NamedIcon } from '@/components/NamedIcon'
import { NotificationMenuItems, type NotificationOptions } from './NotificationMenuItems'
import { SidebarToggle } from '@/components/SidebarToggle'
import { TitleBarSpacer } from '@/components/TitleBarSpacer'
import { ToolbarButton } from '@/components/ToolbarButton'
import { useAttachableChats } from '@/chat/use-attachable-chats'
import { actionsOf, quickOf } from './list'
import { cn } from '@/lib/utils'

/**
 * Above the open notification: its title, Renshi's two icons, the ones its app chose for its kind (two at most), and ⋯
 * with the same menu as a right-click. For several selected together: what can be done with them all. An app being
 * built's (`embedded`, in its tab: no window bar) starts with Show as banner.
 */
export function NotificationBar({
  notifications,
  app,
  on,
  openLabel,
  embedded = false,
  onBack
}: {
  notifications: AppNotification[]
  app?: NotificationApp
  on: NotificationOptions
  openLabel?: string
  /** In a tab: no sidebar toggle, no window drag. */
  embedded?: boolean
  /** Back to the list, in a window too narrow for both. */
  onBack?: () => void
}) {
  const chats = useAttachableChats()
  const [n] = notifications
  const several = notifications.length > 1
  const live = notifications.filter((m) => !m.archived)
  const read = live.every((m) => m.read)
  /** All archived: Unarchive stands for both the read icon and Archive. */
  const archiveLabel = `${live.length ? 'Archive' : 'Unarchive'}${several ? ' notifications' : ''}`
  const attachable = notifications.every((m) => m.item)
  const quick = quickOf(app, notifications)
  return (
    <header className={cn('flex h-11 shrink-0 items-center gap-1 border-b pr-2 pl-4', !embedded && 'app-drag')}>
      {onBack && (
        <>
          {!embedded && <SidebarToggle />}
          <Button variant="ghost" size="icon-sm" aria-label="Back" className="app-no-drag" onClick={onBack}>
            <ArrowLeftIcon />
          </Button>
        </>
      )}
      <h2 className="flex min-w-0 flex-1 items-baseline gap-2 pr-2 text-sm font-medium">
        {!several && n.key && <span className="shrink-0 font-mono text-xs text-muted-foreground">{n.key}</span>}
        {!several && <span className="truncate">{n.title}</span>}
      </h2>
      <div className="flex items-center gap-1 app-no-drag">
        {on.showBanner && (
          <ToolbarButton side="bottom" tooltip="Show as banner" aria-label="Show as banner" onClick={on.showBanner}>
            <BellIcon />
          </ToolbarButton>
        )}
        {(live.length > 0 || !on.archive) && (
          <ToolbarButton side="bottom" tooltip={read ? 'Mark as unread' : 'Mark as read'} aria-label={read ? 'Mark as unread' : 'Mark as read'} onClick={on.toggleRead}>
            {read ? <MailIcon /> : <MailOpenIcon />}
          </ToolbarButton>
        )}
        {on.archive && (
          <ToolbarButton side="bottom" tooltip={archiveLabel} aria-label={archiveLabel} onClick={on.archive}>
            {live.length ? <ArchiveIcon /> : <ArchiveRestoreIcon />}
          </ToolbarButton>
        )}
        <ToolbarButton side="bottom" tooltip={several ? 'Delete notifications' : 'Delete notification'} aria-label={several ? 'Delete notifications' : 'Delete notification'} onClick={on.remove}>
          <Trash2Icon />
        </ToolbarButton>
        {quick.map((id) => {
          if (id === START_SESSION) {
            return (
              attachable && (
                <ToolbarButton key={id} side="bottom" tooltip="Start session" aria-label="Start session" onClick={on.start}>
                  <PlayIcon />
                </ToolbarButton>
              )
            )
          }
          const attach = id === ATTACH_TO_CHAT
          const action = actionsOf(app, notifications).find((a) => a.id === id)
          if (attach ? !attachable || !chats.length : !action) return null
          const label = attach ? 'Attach to chat' : action!.label
          const icon = attach ? <PaperclipIcon /> : <NamedIcon name={action!.icon} />
          const choices = attach
            ? chats.map((c) => ({ id: c.id, label: c.name, run: () => on.attach(c.id, c.name) }))
            : action!.options?.map((o) => ({ ...o, run: () => on.act(action!, o.id) }))
          if (!choices?.length) {
            return (
              <ToolbarButton key={id} side="bottom" tooltip={label} aria-label={label} onClick={() => on.act(action!)}>
                {icon}
              </ToolbarButton>
            )
          }
          return (
            <DropdownMenu key={id}>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={label}>
                  {icon}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {choices.map((c) => (
                  <DropdownMenuItem key={c.id} onSelect={c.run}>
                    <span className="truncate">{c.label}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )
        })}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="More">
              <MoreHorizontalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <NotificationMenuItems notifications={notifications} app={app} menu="dropdown" openLabel={openLabel} on={on} />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {!embedded && <TitleBarSpacer />}
    </header>
  )
}
