import type { ComponentProps } from 'react'
import { ChevronDownIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { Button } from '@renshi/design/components/button'
import { ButtonGroup, ButtonGroupSeparator } from '@renshi/design/components/button-group'
import { DropdownMenu, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Spinner } from '@renshi/design/components/spinner'
import { ButtonShortcut } from '@/components/ButtonShortcut'
import { ChatBadge } from '@/chat/ChatBadge'
import { ChatTargetMenu } from '@/chat/ChatTargetMenu'
import { severalChats, useChatTargets } from '@/chat/chat-targets'
import { ariaShortcut } from '@/lib/shortcuts'

/**
 * "Add to chat" for something made in the workspace (a comment, a screenshot): a split button whose main part goes
 * to the chat on screen (⌘↵), reading "Add to chat ‹badge›" with several open chats, and whose chevron lists the
 * open chats and "New chat" (`ChatTargetMenu`). Plain "Add to chat" only outside a session's workspace (no
 * `ChatTargets`), where there is nothing else to pick.
 */
export function AddToChatButton({
  driver,
  busy,
  disabled,
  size = 'default',
  showKey = true,
  menuOpen,
  onMenuOpenChange,
  onAdd
}: {
  /** Marked in the menu: the chat whose agent drives the browser it comes from. */
  driver?: ChatId
  busy?: boolean
  disabled?: boolean
  size?: 'default' | 'sm' | 'xs'
  /** Shows ⌘↵ on the main part. */
  showKey?: boolean
  /** Controlled by the host for ⇧⌘↵. */
  menuOpen?: boolean
  onMenuOpenChange?: (open: boolean) => void
  /** Nothing for the default (the chat on screen), else the chat picked, or null for a new one. */
  onAdd: (chat?: ChatId | null) => void
}) {
  const targets = useChatTargets()
  const spinner = busy && <Spinner data-icon="inline-start" />
  const key = showKey && !busy && <ButtonShortcut keys="mod+enter" />
  const keyshortcuts = showKey ? ariaShortcut('mod+enter') : undefined
  if (!targets) {
    return (
      <Button type="button" size={size} disabled={busy || disabled} aria-keyshortcuts={keyshortcuts} onClick={() => onAdd()}>
        {spinner}
        Add to chat
        {key}
      </Button>
    )
  }
  const current = severalChats(targets) ? targets.chats.find((c) => c.id === targets.current) : undefined
  const iconSize: ComponentProps<typeof Button>['size'] = size === 'default' ? 'icon' : `icon-${size}`
  return (
    <ButtonGroup>
      <Button
        type="button"
        size={size}
        disabled={busy || disabled}
        aria-label={current ? `Add to ${current.name}` : undefined}
        aria-keyshortcuts={keyshortcuts}
        onClick={() => onAdd()}
      >
        {spinner}
        Add to chat
        {current && <ChatBadge slot={current.slot} onPrimary />}
        {key}
      </Button>
      {/* eslint-disable-next-line shadcn/no-restyle -- The one split button on the primary colour, where the border's grey does not show. */}
      <ButtonGroupSeparator className="bg-primary-foreground/20" />
      <DropdownMenu open={menuOpen} onOpenChange={onMenuOpenChange}>
        <DropdownMenuTrigger asChild>
          <Button type="button" size={iconSize} disabled={busy || disabled} aria-label="Pick the chat">
            <ChevronDownIcon />
          </Button>
        </DropdownMenuTrigger>
        <ChatTargetMenu targets={targets} driver={driver} onPick={onAdd} />
      </DropdownMenu>
    </ButtonGroup>
  )
}
