import { useEffect, useRef, useState } from 'react'
import type { ChatId } from '../../../shared/core/ids'
import type { ChatMeta } from '../../../shared/core/sessions'
import { chatClosable } from '../../../shared/chats'
import { SHORTCUTS } from '../../../shared/core/shortcuts'
import { ChatTab } from '@/chat/ChatTab'
import { useKeyHints } from '@/hooks/use-key-hints'
import { ariaShortcut } from '@/lib/shortcuts'
import { pillKeyMove } from '@/lib/pill-keys'
import { wheelToScroll } from '@/lib/wheel-scroll'

/**
 * The session's open chats as pills on the session bar (from two chats on: `chatBarLayout`), in slot order. A
 * `tablist`: Tab reaches one pill (the one focused last, else the active one), ←/→ (Home/End) move the focus without
 * showing anything, ↵/Space show. Each pill hugs its name; when they do not fit, the inactive pills shrink (their names
 * truncate, down to badge and status) and the active one keeps its name. Only when even that does not fit does the list
 * scroll sideways (no scrollbar, a mouse wheel too), the active pill kept in view. The + and Closed chats sit after it,
 * outside the scroller. While ⌘ (Ctrl) is held (`useKeyHints`), the pill ⌃⇥ would show (`nextId`) shows that key.
 */
export function ChatTabs({
  chats,
  activeId,
  nextId,
  previousId,
  compact,
  onSelect,
  onRename,
  onClose
}: {
  /** The open chats, by slot. */
  chats: ChatMeta[]
  activeId: ChatId
  /** The chats ⌃⇥ and ⌃⇧⇥ would show (`neighbourChat`). */
  nextId?: ChatId
  previousId?: ChatId
  /** Narrow pane: inactive pills drop their names. */
  compact: boolean
  onSelect: (chatId: ChatId) => void
  onRename: (chatId: ChatId, name: string) => void
  onClose: (chatId: ChatId) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  // The pill keyboard focus is on (or was on last), while focus is in the list; otherwise the active one is the stop.
  const [focused, setFocused] = useState<ChatId | null>(null)
  const stop = chats.some((c) => c.id === focused) ? focused : activeId
  const keyHints = useKeyHints()
  const keyShortcuts = (id: ChatId) =>
    [id === nextId && SHORTCUTS.nextChat.keys, id === previousId && SHORTCUTS.previousChat.keys]
      .filter((k) => k !== false)
      .map(ariaShortcut)
      .join(' ') || undefined

  // A mouse wheel scrolls the pills sideways when they overflow. Added by hand: React's onWheel is passive, so it could
  // not keep the wheel from scrolling anything else.
  useEffect(() => {
    const el = list.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      const by = wheelToScroll(e.deltaX, e.deltaY, el.scrollWidth > el.clientWidth)
      if (by === null) return
      e.preventDefault()
      el.scrollLeft += by
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  return (
    <div
      ref={list}
      role="tablist"
      aria-label="Chats"
      className="scrollbar-none flex min-w-0 items-center gap-1 overflow-x-auto p-0.5 app-no-drag"
      onFocus={(e) => {
        const id = (e.target as HTMLElement).dataset.chatPill
        if (id) setFocused(id as ChatId)
      }}
      onBlur={(e) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setFocused(null)
      }}
      onKeyDown={(e) => {
        const index = chats.findIndex((c) => c.id === stop)
        const onPill = !!(e.target as HTMLElement).dataset.chatPill
        const next = pillKeyMove({ onPill, handled: e.defaultPrevented }, index, e.key, chats.length)
        if (next === null) return
        e.preventDefault()
        list.current?.querySelector<HTMLElement>(`[data-chat-pill="${chats[next].id}"]`)?.focus()
      }}
    >
      {chats.map((chat) => (
        <ChatTab
          key={chat.id}
          chat={chat}
          active={chat.id === activeId}
          compact={compact}
          closable={chatClosable(chat, chats.length)}
          tabStop={chat.id === stop}
          keyHint={keyHints && chat.id === nextId && chat.id !== activeId}
          keyShortcuts={chat.id === activeId ? undefined : keyShortcuts(chat.id)}
          onSelect={() => onSelect(chat.id)}
          onRename={(name) => onRename(chat.id, name)}
          onClose={() => onClose(chat.id)}
        />
      ))}
    </div>
  )
}
