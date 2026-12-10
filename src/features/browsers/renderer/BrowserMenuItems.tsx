import { EraserIcon, MessagesSquareIcon, PencilIcon, UndoIcon, XIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import type { BrowserChat } from './browsers'
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger
} from '@renshi/design/components/context-menu'
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@renshi/design/components/dropdown-menu'
import { ChatBadge } from '@/chat/ChatBadge'

const PRIMITIVES = {
  dropdown: {
    Item: DropdownMenuItem,
    Separator: DropdownMenuSeparator,
    Shortcut: DropdownMenuShortcut,
    Sub: DropdownMenuSub,
    SubTrigger: DropdownMenuSubTrigger,
    SubContent: DropdownMenuSubContent
  },
  context: {
    Item: ContextMenuItem,
    Separator: ContextMenuSeparator,
    Shortcut: ContextMenuShortcut,
    Sub: ContextMenuSub,
    SubTrigger: ContextMenuSubTrigger,
    SubContent: ContextMenuSubContent
  }
}

/**
 * What can be done with a browser, in its toolbar's ⋯ (`dropdown`) and its tab's context menu (`context`): Rename,
 * Show chat (its driver), Give to chat ▸ (the open chats whose agents have the browser tools, but the driver), Take
 * back, Clear sign-ins and Close.
 */
export function BrowserMenuItems({
  menu,
  driver,
  chats,
  onShowChat,
  onGive,
  onTakeBack,
  onRename,
  onClearSignIns,
  onClose
}: {
  menu: keyof typeof PRIMITIVES
  driver?: BrowserChat
  /** Chats it can be given to. */
  chats: BrowserChat[]
  onShowChat: (chatId: ChatId) => void
  onGive: (chatId: ChatId) => void
  onTakeBack: () => void
  /** Names it in place on its pill. */
  onRename: () => void
  /** Given for a browser on an identity. */
  onClearSignIns?: () => void
  onClose: () => void
}) {
  const { Item, Separator, Shortcut, Sub, SubTrigger, SubContent } = PRIMITIVES[menu]
  const others = chats.filter((c) => c.id !== driver?.id)
  return (
    <>
      <Item onSelect={onRename}>
        <PencilIcon />
        Rename
        <Shortcut>F2</Shortcut>
      </Item>
      {driver && (
        <Item onSelect={() => onShowChat(driver.id)}>
          <MessagesSquareIcon />
          Show chat
        </Item>
      )}
      {others.length > 0 && (
        <Sub>
          <SubTrigger>Give to chat</SubTrigger>
          <SubContent>
            {others.map((chat) => (
              <Item key={chat.id} onSelect={() => onGive(chat.id)}>
                <ChatBadge slot={chat.slot} />
                <span className="truncate">{chat.name}</span>
              </Item>
            ))}
          </SubContent>
        </Sub>
      )}
      {driver && (
        <Item onSelect={onTakeBack}>
          <UndoIcon />
          Take back
        </Item>
      )}
      {onClearSignIns && (
        <Item onSelect={onClearSignIns}>
          <EraserIcon />
          Clear sign-ins
        </Item>
      )}
      <Separator />
      <Item onSelect={onClose}>
        <XIcon />
        Close
      </Item>
    </>
  )
}
