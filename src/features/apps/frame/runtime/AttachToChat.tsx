import { ChevronDownIcon, PaperclipIcon, PlusIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import type { ReactElement } from 'react'
import type { FrameChat } from '../../shared/frame'
import { cn } from '@/lib/utils'

/**
 * "Attach to chat" in an app (`AttachToChatButton` and `AttachToChatMenuItem` of `@renshi/app`), on the chats in progress
 * Renshi pushes (`FrameState.chats`, the one on screen first). `onAttach` takes a chat's id, `'new'` (a new session with
 * the item), or nothing (the chat on screen).
 */

type Attach = (chat?: string) => void

/**
 * What the press does: start a session (no chat in progress), go to the chat on screen (the only one: the new session
 * page on screen with no other chat in progress too), else list them.
 */
export type AttachChoice = { kind: 'new' } | { kind: 'onScreen'; chat: FrameChat } | { kind: 'list' }

export function attachChoice(chats: readonly FrameChat[]): AttachChoice {
  if (!chats.length) return { kind: 'new' }
  if (chats.length === 1 && chats[0].onScreen) return { kind: 'onScreen', chat: chats[0] }
  return { kind: 'list' }
}

/** The list starts with "New session", unless the page on screen is itself a new session: then that page is the only one. */
export const offersNewSession = (chats: readonly FrameChat[]): boolean => !chats.some((chat) => chat.onScreen && chat.draft)

/** "Start a session with this issue": the item's `kind`, else "item". */
export const startTooltip = (kind: string | undefined) => `Start a session with this ${kind?.trim().toLowerCase() || 'item'}`

/** A chat's dot, by its state (`ChatChoices`, Ask agent's target). */
export const DOT: Record<FrameChat['status'], string> = {
  running: 'bg-info',
  waiting: 'bg-warning',
  error: 'bg-destructive',
  done: 'bg-success',
  idle: 'bg-muted-foreground/40'
}

export const STATUS_WORDS: Record<FrameChat['status'], string> = {
  running: 'Working',
  waiting: 'Waiting for you',
  error: 'Stopped with an error',
  done: 'Done',
  idle: 'Idle'
}

/**
 * "New session" (`offersNewSession`), then the chats in progress: dot, name, project in grey. `newKeys`: the key that
 * sends to a new session.
 */
export function ChatChoices({ chats, onAttach, newKeys }: { chats: readonly FrameChat[]; onAttach: Attach; newKeys?: string }) {
  return (
    <>
      {offersNewSession(chats) && (
        <>
          <DropdownMenuItem onSelect={() => onAttach('new')}>
            <PlusIcon />
            New session
            {newKeys && <DropdownMenuShortcut>{newKeys}</DropdownMenuShortcut>}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      )}
      <DropdownMenuGroup>
        <DropdownMenuLabel>Chats in progress</DropdownMenuLabel>
        {chats.map((chat) => (
          <DropdownMenuItem key={chat.id} onSelect={() => onAttach(chat.id)}>
            <span role="img" aria-label={STATUS_WORDS[chat.status]} className={cn('size-2 shrink-0 rounded-full', DOT[chat.status])} />
            <span className="min-w-0 truncate">{chat.name}</span>
            <span className="ml-auto max-w-32 shrink-0 truncate pl-2 text-xs text-muted-foreground">{chat.project}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuGroup>
    </>
  )
}

export type AttachButtonSize = 'xs' | 'sm' | 'default'

const ICON_SIZE = { xs: 'icon-xs', sm: 'icon-sm', default: 'icon' } as const

function WithTooltip({ text, children }: { text: string | undefined; children: ReactElement }) {
  if (!text) return children
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  )
}

/**
 * The button: plain when its press has one place to go (a new session with the item when no chat is in progress, the
 * chat on screen when it is the only one), else a menu of "New session" and the chats in progress, with a chevron.
 * `iconOnly`: the paperclip alone (and the chevron), for a narrow toolbar.
 */
export function AttachToChatButton({
  chats,
  onAttach,
  kind,
  size = 'sm',
  variant = 'ghost',
  iconOnly = false
}: {
  chats: readonly FrameChat[]
  onAttach: Attach
  /** The item's kind, for the tooltip of a press that starts a session. */
  kind?: string
  size?: AttachButtonSize
  variant?: 'ghost' | 'outline'
  iconOnly?: boolean
}) {
  const choice = attachChoice(chats)
  const label = iconOnly ? undefined : 'Attach to chat'
  if (choice.kind !== 'list') {
    const tooltip = choice.kind === 'new' ? startTooltip(kind) : `Attach to ${choice.chat.name}`
    return (
      <WithTooltip text={tooltip}>
        <Button
          variant={variant}
          size={iconOnly ? ICON_SIZE[size] : size}
          aria-label={iconOnly ? 'Attach to chat' : undefined}
          onClick={() => onAttach(choice.kind === 'new' ? 'new' : choice.chat.id)}
        >
          <PaperclipIcon />
          {label}
        </Button>
      </WithTooltip>
    )
  }
  return (
    <DropdownMenu>
      <WithTooltip text={iconOnly ? 'Attach to chat' : undefined}>
        <DropdownMenuTrigger asChild>
          <Button variant={variant} size={size} aria-label={iconOnly ? 'Attach to chat' : undefined}>
            <PaperclipIcon />
            {label}
            <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
      </WithTooltip>
      <DropdownMenuContent align="start" className="w-80">
        <ChatChoices chats={chats} onAttach={onAttach} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The same choice inside an app's DropdownMenu (`AttachToChatMenuItem`): one item when the press has one place to go,
 * else a submenu of "New session" and the chats in progress.
 */
export function AttachToChatItems({ chats, onAttach }: { chats: readonly FrameChat[]; onAttach: Attach }) {
  const choice = attachChoice(chats)
  if (choice.kind !== 'list') {
    return (
      <DropdownMenuItem onSelect={() => onAttach(choice.kind === 'new' ? 'new' : choice.chat.id)}>
        <PaperclipIcon />
        Attach to chat
      </DropdownMenuItem>
    )
  }
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <PaperclipIcon />
        Attach to chat
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-80">
        <ChatChoices chats={chats} onAttach={onAttach} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
