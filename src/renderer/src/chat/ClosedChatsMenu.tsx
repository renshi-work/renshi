import { HistoryIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import type { ChatMeta } from '../../../shared/core/sessions'
import { Button } from '@renshi/design/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { ChatBadge } from '@/chat/ChatBadge'

/**
 * The session bar's Closed chats button (after the chats and the +, while some are closed): the session's closed
 * chats, most recently closed first; picking one reopens it. At the open-chat limit the items are off and the menu says
 * why. Its menu is portaled to `<body>`, so the browser's native view steps aside while it is open.
 */
export function ClosedChatsMenu({
  closed,
  full,
  onReopen
}: {
  /** `closedChats(meta)`: most recently closed first. */
  closed: ChatMeta[]
  /** As many chats are open as a session takes. */
  full: boolean
  onReopen: (chatId: ChatId) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-xs" className="text-muted-foreground" aria-label="Closed chats">
          <HistoryIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>Closed chats</DropdownMenuLabel>
        <DropdownMenuGroup>
          {closed.map((chat) => (
            <DropdownMenuItem key={chat.id} disabled={full} onSelect={() => onReopen(chat.id)}>
              <ChatBadge slot={chat.slot} />
              <span className="min-w-0 flex-1 truncate">{chat.name}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        {full && (
          <>
            <DropdownMenuSeparator />
            <p className="px-2 py-1.5 text-xs text-muted-foreground">Close a chat to reopen one</p>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
