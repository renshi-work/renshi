import { useEffect, useRef, useState } from 'react'
import { PencilIcon, XIcon } from 'lucide-react'
import { SHORTCUTS } from '../../../shared/core/shortcuts'
import { chatActivity } from '../../../shared/chats'
import type { ChatMeta } from '../../../shared/core/sessions'
import { Button } from '@renshi/design/components/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger
} from '@renshi/design/components/context-menu'
import { ChatBadge } from '@/chat/ChatBadge'
import { ActivityIcon } from '@/components/ActivityIcon'
import { KeyHint } from '@/components/KeyHint'
import { shortcutLabel } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'

/**
 * One chat's pill on the session bar: its badge, status icon (`ActivityIcon`, only when something is happening:
 * working, waiting, error, finished unseen; none at rest) and name (bold while unread), and × on the active pill and on
 * hover (middle-click closes too). Keys (the tablist moves focus with ←/→): ↵ or Space shows it, ↵ on the active pill or
 * F2 renames, Delete closes. Double-click, ↵, F2 or the menu's Rename renames it in place: ↵ or a click anywhere else
 * saves, Esc cancels. Right-click: Rename, Close. A chat that cannot close (`chatClosable`) has no × and no Close.
 * `keyHint`: ⌃⇥ at the right edge, over the × and the faded end of the name (the pill keeps its width), or after the
 * badge on a compact pill.
 */
export function ChatTab({
  chat,
  active,
  compact,
  closable,
  tabStop,
  keyHint,
  keyShortcuts,
  onSelect,
  onRename,
  onClose
}: {
  chat: ChatMeta
  active: boolean
  /** Narrow pane: inactive pills keep only their badge and status. */
  compact: boolean
  /** `chatClosable`: false for the last open chat and one whose agent works. */
  closable: boolean
  /** The pill takes the keyboard's focus when Tab reaches the chats (roving tabIndex). */
  tabStop: boolean
  /** ⌘ (Ctrl) is held and this is the chat ⌃⇥ would show: it shows that key. */
  keyHint: boolean
  /** `aria-keyshortcuts`: ⌃⇥ / ⌃⇧⇥ on the pills they would show. */
  keyShortcuts?: string
  onSelect: () => void
  onRename: (name: string) => void
  /** Closes the chat at once (it comes back from Closed chats). */
  onClose: () => void
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const pill = useRef<HTMLDivElement>(null)
  const activity = chatActivity(chat)
  const showName = active || !compact
  // A narrow pane's inactive pills keep only their badge and status, so no × either.
  const showClose = closable && showName

  const commit = () => {
    if (editing !== null && editing.trim() && editing.trim() !== chat.name) onRename(editing.trim())
    setEditing(null)
  }
  // The listener below is added once per rename and reads the latest `commit` (the text typed so far) through a ref.
  const commitRef = useRef(commit)
  useEffect(() => {
    commitRef.current = commit
  })
  // A press anywhere outside the field saves it, even when the field had lost the caret (the menu's Rename hands focus
  // around as it closes). Blurring a focused field saves through its onBlur, so it is saved once.
  const isEditing = editing !== null
  useEffect(() => {
    if (!isEditing) return
    const onPointerDown = (e: PointerEvent) => {
      const field = input.current
      if (!field || (e.target instanceof Node && field.contains(e.target))) return
      if (document.activeElement === field) field.blur()
      else commitRef.current()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [isEditing])

  // The active pill stays in view when the chats scroll sideways (even shrunk they do not fit, or it just became active).
  useEffect(() => {
    if (active) pill.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active, compact])

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={pill}
          role="tab"
          tabIndex={tabStop ? 0 : -1}
          aria-selected={active}
          aria-keyshortcuts={keyShortcuts}
          data-chat-pill={chat.id}
          className={cn(
            'group/chat-tab relative flex h-7 cursor-default items-center gap-1.5 rounded-md px-2 text-xs font-medium outline-none select-none app-no-drag focus-visible:ring-2 focus-visible:ring-ring',
            // When the pills do not fit they shrink, their names truncating (the inactive ones well before the active one),
            // down to a few letters, more on the active one. A pill without a name keeps its badge and status.
            active ? cn('min-w-24 shrink', showClose && 'pr-1') : showName ? 'min-w-18 shrink-6' : 'shrink-0',
            active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-accent/60'
          )}
          // Not the second click of a double-click: selecting puts the caret in the composer a frame later, which would
          // take it from the rename field the double-click opens.
          onClick={(e) => {
            if (!isEditing && e.detail < 2) onSelect()
          }}
          onDoubleClick={() => {
            if (!isEditing) setEditing(chat.name)
          }}
          // Middle click closes, as browser tabs do.
          onAuxClick={(e) => {
            if (e.button === 1 && closable) onClose()
          }}
          onKeyDown={(e) => {
            if (isEditing || e.target !== e.currentTarget) return
            if (e.key === 'F2' || (e.key === 'Enter' && active)) {
              e.preventDefault()
              setEditing(chat.name)
            } else if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onSelect()
            } else if (e.key === 'Delete' && closable) {
              e.preventDefault()
              onClose()
            }
          }}
        >
          <ChatBadge slot={chat.slot} />
          <ActivityIcon activity={activity} label className="shrink-0" />
          {(showName || isEditing) && (
            // The field lies over the name and the ×, which keep their place (hidden): the pill, and so its neighbours,
            // keep their width (a short name gets a little more room while it is renamed).
            <span className={cn('relative flex h-5 min-w-0 items-center gap-1.5', isEditing && 'min-w-24')}>
              <span
                className={cn(
                  'max-w-48 min-w-0 truncate',
                  chat.unread && 'font-semibold text-foreground',
                  // An inactive pill keeps no room for its ×: it shows over the name's end, which fades under it.
                  showClose && !active && 'group-hover/chat-tab:mask-r-from-40% group-hover/chat-tab:mask-r-to-80%',
                  isEditing && 'invisible'
                )}
              >
                {chat.name}
              </span>
              {showClose && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  // Delete closes from the keyboard: the × is not a stop of its own in the tablist.
                  tabIndex={-1}
                  // Kept (hidden) while renaming, so the pill keeps its width.
                  disabled={isEditing}
                  className={cn(
                    'size-5 text-muted-foreground',
                    !active && 'absolute -right-1 opacity-0 group-hover/chat-tab:opacity-100',
                    isEditing && 'invisible'
                  )}
                  aria-label={`Close ${chat.name}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    onClose()
                  }}
                >
                  <XIcon />
                </Button>
              )}
              {isEditing && (
                <input
                  ref={input}
                  autoFocus
                  aria-label="Chat name"
                  value={editing}
                  spellCheck={false}
                  className="absolute inset-y-0 right-1.5 -left-0.5 h-5 min-w-0 rounded-sm bg-background px-0.5 text-xs ring-1 ring-ring outline-none select-text"
                  // Presses in the field are the field's: they neither select the tab (which moves the caret to the
                  // composer) nor close it (middle click).
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onAuxClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setEditing(e.target.value)}
                  onBlur={commit}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      commit()
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      setEditing(null)
                    }
                  }}
                />
              )}
            </span>
          )}
          {keyHint && !isEditing && !showName && <KeyHint keys={SHORTCUTS.nextChat.keys} />}
          {keyHint && !isEditing && showName && (
            <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center rounded-r-md bg-linear-to-r from-transparent to-background to-40% pr-1.5 pl-4">
              <KeyHint keys={SHORTCUTS.nextChat.keys} />
            </span>
          )}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-56"
        // Rename opened the field: the caret stays in it rather than going back where it was before the menu.
        onCloseAutoFocus={(e) => {
          if (!input.current) return
          e.preventDefault()
          input.current.focus()
        }}
      >
        <ContextMenuItem onSelect={() => setEditing(chat.name)}>
          <PencilIcon />
          Rename…
        </ContextMenuItem>
        {closable && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={onClose}>
              <XIcon />
              Close chat
              <ContextMenuShortcut>{shortcutLabel(SHORTCUTS.closeChat.keys)}</ContextMenuShortcut>
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  )
}
