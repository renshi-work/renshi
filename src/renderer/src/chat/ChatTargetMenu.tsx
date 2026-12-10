import type { ComponentProps, KeyboardEvent } from 'react'
import { PlusIcon } from 'lucide-react'
import { chatActivity, MAX_OPEN_CHATS } from '../../../shared/chats'
import type { ChatId } from '../../../shared/core/ids'
import type { ChatMeta } from '../../../shared/core/sessions'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut
} from '@renshi/design/components/dropdown-menu'
import { ChatBadge } from '@/chat/ChatBadge'
import { ActivityIcon } from '@/components/ActivityIcon'
import { chatsFull, type ChatTargets } from '@/chat/chat-targets'

/** What the row says besides the name: where the user is, who drives the browser, what its agent is doing. */
function notes(chat: ChatMeta, targets: ChatTargets, driver?: ChatId): string {
  const words: string[] = []
  if (chat.id === targets.current) words.push('on screen')
  if (chat.id === driver) words.push('drives this browser')
  if (chat.waiting) words.push('waiting for approval')
  else if (chat.status === 'running') words.push('working')
  return words.join(' · ')
}

/**
 * The menu of a "send it to a chat" split button: the open chats (badge, status, name, a note), then "New chat".
 * In it, the digit of a chat's badge picks it and N a new chat (Radix's type-ahead is skipped for those keys).
 */
export function ChatTargetMenu({
  targets,
  driver,
  onPick,
  align = 'end',
  side
}: {
  targets: ChatTargets
  /** The chat whose agent drives the browser the capture comes from. */
  driver?: ChatId
  /** A chat, or null for a new one. */
  onPick: (chat: ChatId | null) => void
  align?: ComponentProps<typeof DropdownMenuContent>['align']
  side?: ComponentProps<typeof DropdownMenuContent>['side']
}) {
  const full = chatsFull(targets)
  const keyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const chat = /^[1-9]$/.test(e.key) ? targets.chats.find((c) => c.slot === Number(e.key)) : undefined
    if (chat) {
      e.preventDefault()
      onPick(chat.id)
    } else if (!full && e.key.toLowerCase() === 'n') {
      e.preventDefault()
      onPick(null)
    }
  }
  return (
    <DropdownMenuContent align={align} side={side} className="w-64" onKeyDown={keyDown}>
      <DropdownMenuLabel>Add to</DropdownMenuLabel>
      {targets.chats.map((chat) => {
        const note = notes(chat, targets, driver)
        return (
          <DropdownMenuItem key={chat.id} onSelect={() => onPick(chat.id)}>
            <ChatBadge slot={chat.slot} />
            <ActivityIcon activity={chatActivity(chat)} label />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{chat.name}</span>
              {note && <span className="truncate text-xs text-muted-foreground">{note}</span>}
            </span>
            {chat.slot <= 9 && <DropdownMenuShortcut>{chat.slot}</DropdownMenuShortcut>}
          </DropdownMenuItem>
        )
      })}
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={full} onSelect={() => onPick(null)}>
        <PlusIcon />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">New chat</span>
          {full && <span className="truncate text-xs text-muted-foreground">{MAX_OPEN_CHATS} chats open</span>}
        </span>
        {!full && <DropdownMenuShortcut>N</DropdownMenuShortcut>}
      </DropdownMenuItem>
    </DropdownMenuContent>
  )
}
