import { ArchiveIcon, ArchiveRestoreIcon, BellIcon, MailIcon, MailOpenIcon, Maximize2Icon, PaperclipIcon, PlayIcon, Trash2Icon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import type { AppNotification, NotificationAction, NotificationApp } from '../shared'
import {
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger
} from '@renshi/design/components/context-menu'
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@renshi/design/components/dropdown-menu'
import { NamedIcon } from '@/components/NamedIcon'
import { useAttachableChats } from '@/chat/use-attachable-chats'
import { actionsOf } from './list'
import { shortcutLabel } from '@/lib/shortcuts'

const PARTS = {
  context: {
    Group: ContextMenuGroup,
    Item: ContextMenuItem,
    Label: ContextMenuLabel,
    Separator: ContextMenuSeparator,
    Shortcut: ContextMenuShortcut,
    Sub: ContextMenuSub,
    SubTrigger: ContextMenuSubTrigger,
    SubContent: ContextMenuSubContent
  },
  dropdown: {
    Group: DropdownMenuGroup,
    Item: DropdownMenuItem,
    Label: DropdownMenuLabel,
    Separator: DropdownMenuSeparator,
    Shortcut: DropdownMenuShortcut,
    Sub: DropdownMenuSub,
    SubTrigger: DropdownMenuSubTrigger,
    SubContent: DropdownMenuSubContent
  }
}

/** What can be done with a notification, or with several selected together, wherever it is asked from. */
export interface NotificationOptions {
  /** On those not archived. */
  toggleRead(): void
  /** Archives those not archived yet, or unarchives them when all are; the Notifications screen only. */
  archive?(): void
  remove(): void
  start(): void
  attach(chat: ChatId, name: string): void
  act(action: NotificationAction, option?: string): void
  /** Its page, in the app full window. */
  open(): void
  /** An app being built: the computer's banner for it, now. */
  showBanner?(): void
}

/**
 * A notification's options: under a right-click on its row and under the ⋯ of its bar. Renshi's own first, then the
 * app's, then Open in ‹app› (`openLabel` for other words); for several, those that make sense together. With `asked`, only that action's
 * choices (its key was pressed: "until when?"). An app being built's start with Show as banner.
 */
export function NotificationMenuItems({
  notifications,
  app,
  menu,
  asked,
  openLabel,
  on
}: {
  notifications: AppNotification[]
  app?: NotificationApp
  menu: keyof typeof PARTS
  asked?: NotificationAction
  openLabel?: string
  on: NotificationOptions
}) {
  const { Group, Item, Label, Separator, Shortcut, Sub, SubTrigger, SubContent } = PARTS[menu]
  const chats = useAttachableChats()
  const actions = actionsOf(app, notifications)
  const live = notifications.filter((n) => !n.archived)
  const read = live.every((n) => n.read)
  const one = notifications.length === 1 ? notifications[0] : undefined
  const choices = (action: NotificationAction) =>
    action.options?.map((o) => (
      <Item key={o.id} onSelect={() => on.act(action, o.id)}>
        {o.label}
      </Item>
    ))
  if (asked) {
    return (
      <Group>
        <Label>{asked.label}</Label>
        {choices(asked)}
      </Group>
    )
  }
  return (
    <>
      {on.showBanner && (
        <>
          <Item onSelect={on.showBanner}>
            <BellIcon />
            Show as banner
          </Item>
          <Separator />
        </>
      )}
      <Group>
        {live.length > 0 && (
          <Item onSelect={on.toggleRead}>
            {read ? <MailIcon /> : <MailOpenIcon />}
            {read ? 'Mark as unread' : 'Mark as read'}
            <Shortcut>U</Shortcut>
          </Item>
        )}
        {on.archive && (
          <Item onSelect={on.archive}>
            {live.length ? <ArchiveIcon /> : <ArchiveRestoreIcon />}
            {`${live.length ? 'Archive' : 'Unarchive'}${one ? '' : ` ${notifications.length} notifications`}`}
            <Shortcut>E</Shortcut>
          </Item>
        )}
        <Item onSelect={on.remove}>
          <Trash2Icon />
          {one ? 'Delete notification' : `Delete ${notifications.length} notifications`}
          <Shortcut>{shortcutLabel('backspace')}</Shortcut>
        </Item>
      </Group>
      {notifications.every((n) => n.item) && (
        <>
          <Separator />
          <Group>
            <Item onSelect={on.start}>
              <PlayIcon />
              Start session
            </Item>
            <Sub>
              <SubTrigger disabled={!chats.length}>
                <PaperclipIcon />
                Attach to chat
              </SubTrigger>
              <SubContent className="max-w-80">
                {chats.map((chat) => (
                  <Item key={chat.id} onSelect={() => on.attach(chat.id, chat.name)}>
                    <span className="truncate">{chat.name}</span>
                  </Item>
                ))}
              </SubContent>
            </Sub>
          </Group>
        </>
      )}
      {actions.length > 0 && (
        <>
          <Separator />
          <Group>
            {actions.map((action) =>
              action.options?.length ? (
                <Sub key={action.id}>
                  <SubTrigger>
                    <NamedIcon name={action.icon} />
                    <span className="flex-1">{action.label}</span>
                    {action.key && <Shortcut>{action.key}</Shortcut>}
                  </SubTrigger>
                  <SubContent>{choices(action)}</SubContent>
                </Sub>
              ) : (
                <Item key={action.id} onSelect={() => on.act(action)}>
                  <NamedIcon name={action.icon} />
                  {action.label}
                  {action.key && <Shortcut>{action.key}</Shortcut>}
                </Item>
              )
            )}
          </Group>
        </>
      )}
      {one?.page && app && (
        <>
          <Separator />
          <Item onSelect={on.open}>
            <Maximize2Icon />
            {openLabel ?? `Open in ${app.name}`}
          </Item>
        </>
      )}
    </>
  )
}
