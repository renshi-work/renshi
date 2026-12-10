import { PaperclipIcon } from 'lucide-react'
import { DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '@renshi/design/components/dropdown-menu'

/**
 * "Attach to chat" in an app's menu (`AttachToChatMenuItem` of `@renshi/app`, for a DropdownMenu): one item when a chat
 * is on screen (the app shows in a session), else a submenu of the open chats, the latest sessions first. What it
 * lists comes from Renshi (`PageLink.useChats`).
 */
export function AttachToChatItems({
  onScreen,
  chats,
  onAttach
}: {
  onScreen: boolean
  chats: { id: string; name: string }[]
  onAttach: (chat?: string) => void
}) {
  if (onScreen) {
    return (
      <DropdownMenuItem onSelect={() => onAttach()}>
        <PaperclipIcon />
        Attach to chat
      </DropdownMenuItem>
    )
  }
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={!chats.length}>
        <PaperclipIcon />
        Attach to chat
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-w-80">
        {chats.map((chat) => (
          <DropdownMenuItem key={chat.id} onSelect={() => onAttach(chat.id)}>
            <span className="truncate">{chat.name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
