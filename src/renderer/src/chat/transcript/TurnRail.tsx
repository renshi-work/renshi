import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, ChevronUpIcon } from 'lucide-react'
import type { ChatId } from '../../../../shared/core/ids'
import type { ChatBranch } from '../../../../shared/core/sessions'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@renshi/design/components/command'
import { Kbd } from '@renshi/design/components/kbd'
import { useMessageScroller, useMessageScrollerScrollable, useMessageScrollerVisibility } from '@renshi/design/components/message-scroller'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { railTicks, railTurnsKeeper, searchTurns, stepTarget, turnOnScreen, type TurnRow } from '@/chat/transcript/turn-rail'
import type { TurnCommand } from '@/lib/workspace'
import { useFromChatItems } from '@/store/sessions/hooks'
import { cn } from '@/lib/utils'

/** How long the pointer rests on the rail before the list opens, and is away before a pointer-opened list closes. */
const HOVER_MS = 150
/** A step made this soon after another goes on from that one's target (a smooth scroll has not reached it yet). */
const STEP_CHAIN_MS = 700
/** Room the chevrons take above and below the ticks. */
const CHEVRONS = 40
/** How long a smooth jump may take before it no longer lands again on its message. */
const SETTLE_MS = 1500

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The thread's turn rail (`transcript/CLAUDE.md`): at the right edge of the chat, one tick per message the user sent,
 * the turn on screen marked. Pointing at it opens the list of those messages, with a search; a pick takes the thread
 * there. Focused, ↑ ↓ go to the previous / next turn. It lives inside the chat's `MessageScroller` and reads the chat's
 * user messages itself (the same array while they are unchanged).
 */
export const TurnRail = memo(function TurnRail({
  chatId,
  branch,
  active,
  command,
  onEscape
}: {
  chatId: ChatId
  branch?: ChatBranch
  /** The chat is on screen: a hidden one shows no rail and ignores commands. */
  active: boolean
  /** Go to Turn, Previous / Next Turn from the menu, the palette or their keys; `n` repeats the same one. */
  command: { command: TurnCommand; n: number } | null
  /** Esc on the rail: the caret goes back to the message box. Stable. */
  onEscape: () => void
}) {
  const [keep] = useState(() => railTurnsKeeper(branch))
  const turns = useFromChatItems(chatId, keep)
  const ids = useMemo(() => turns.map((t) => t.id), [turns])
  const scrollable = useMessageScrollerScrollable()
  const { currentAnchorId } = useMessageScrollerVisibility()
  const { scrollToMessage, scrollToEnd } = useMessageScroller()
  // The turn gone to last (a step, a pick), until the user scrolls the thread themselves (`turnOnScreen`).
  const [went, setWent] = useState<string | null>(null)
  const current = turnOnScreen(currentAnchorId, !scrollable.end, ids, went)
  const shows = active && turns.length >= 2 && (scrollable.start || scrollable.end)

  const railRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [top, setTop] = useState(0)
  const [height, setHeight] = useState(0)

  // ---- going to a turn ----
  const lastStep = useRef<{ target: string; at: number } | null>(null)
  const viewportOf = () => railRef.current?.parentElement?.querySelector<HTMLElement>('[data-slot="message-scroller-viewport"]') ?? null
  // Once a smooth jump ends, it lands again on its message: the turns it passed were drawn on the way
  // (`content-visibility`) and moved it. Dropped when the user scrolls meanwhile.
  const settle = useRef<(() => void) | null>(null)
  const go = (target: string | 'end') => {
    const behavior: ScrollBehavior = reducedMotion() ? 'instant' : 'smooth'
    setWent(target === 'end' ? null : target)
    settle.current?.()
    if (target === 'end') return scrollToEnd({ behavior })
    const viewport = viewportOf()
    if (!viewport) return scrollToMessage(target, { align: 'start', behavior })
    if (!placeTurn(viewport, target, behavior) || behavior !== 'smooth') return
    const land = () => {
      settle.current?.()
      placeTurn(viewport, target, 'instant')
    }
    viewport.addEventListener('scrollend', land, { once: true })
    // A jump that does not move the thread fires no `scrollend`: the next scroll (a message sent) must not land here.
    const expire = window.setTimeout(() => settle.current?.(), SETTLE_MS)
    settle.current = () => {
      viewport.removeEventListener('scrollend', land)
      window.clearTimeout(expire)
      settle.current = null
    }
  }
  /**
   * Puts the turn at the top of the thread, or, when it is too near the end to get there, takes the thread to its end:
   * the scroller would add blank room under the last turn to bring it up, then drop it at the next scroll (the thread
   * jumping back). Whether the thread moves.
   */
  const placeTurn = (viewport: HTMLElement, id: string, behavior: ScrollBehavior): boolean => {
    const element = viewport.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(id)}"]`)
    if (!element) return scrollToMessage(id, { align: 'start', behavior })
    const spacer = viewport.querySelector<HTMLElement>('[data-message-scroller-spacer]')
    const end = viewport.scrollHeight - viewport.clientHeight - (spacer && !spacer.hidden ? spacer.offsetHeight : 0)
    const top = element.getBoundingClientRect().top - viewport.getBoundingClientRect().top + viewport.scrollTop
    const dest = Math.max(0, Math.min(top, end))
    const moves = Math.abs(viewport.scrollTop - dest) > 1
    if (top > end + 1) scrollToEnd({ behavior })
    else scrollToMessage(id, { align: 'start', behavior })
    return moves
  }
  useEffect(() => () => settle.current?.(), [])
  const step = (offset: -1 | 1) => {
    const last = lastStep.current
    const from = last && Date.now() - last.at < STEP_CHAIN_MS && last.target !== 'end' ? last.target : current
    const target = stepTarget(ids, from, offset)
    if (!target) return
    lastStep.current = { target, at: Date.now() }
    go(target)
  }

  // The user moving the thread (wheel, touch, keys, the scroll-to-end button) forgets the turn gone to.
  useEffect(() => {
    const root = railRef.current?.parentElement
    const viewport = root?.querySelector<HTMLElement>('[data-slot="message-scroller-viewport"]')
    if (!root || !viewport) return
    const forget = (e: Event) => {
      // The wheel the rail forwards is the user's too.
      if (e.type !== 'click' || (e.target as Element).closest('[data-slot="message-scroller-button"]')) {
        setWent(null)
        settle.current?.()
      }
    }
    const events = ['wheel', 'touchmove', 'keydown'] as const
    for (const type of events) viewport.addEventListener(type, forget, { passive: true })
    root.addEventListener('click', forget)
    return () => {
      for (const type of events) viewport.removeEventListener(type, forget)
      root.removeEventListener('click', forget)
    }
  }, [shows])

  // ---- the list ----
  const [open, setOpen] = useState<null | 'pointer' | 'key'>(null)
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState('')
  const rows = useMemo(() => searchTurns(turns, query), [turns, query])
  const restore = useRef<HTMLElement | null>(null)
  const hoverTimer = useRef<number | undefined>(undefined)
  const clicked = useRef(false)
  const listRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const show = (by: 'pointer' | 'key', typed = '') => {
    window.clearTimeout(hoverTimer.current)
    // Already open (pointing at the rail opened it): a click puts the caret in its search.
    if (open) return searchRef.current?.focus({ preventScroll: true })
    const focused = document.activeElement
    restore.current = focused instanceof HTMLElement && focused !== document.body ? focused : null
    clicked.current = false
    setQuery(typed)
    setHighlight(typed ? (searchTurns(turns, typed)[0]?.turn.id ?? '') : (current ?? ids.at(-1) ?? ''))
    setOpen(by)
  }
  const close = () => {
    window.clearTimeout(hoverTimer.current)
    setOpen(null)
  }
  const pointerIn = () => {
    window.clearTimeout(hoverTimer.current)
    if (!open) hoverTimer.current = window.setTimeout(() => show('pointer'), HOVER_MS)
  }
  const pointerOut = () => {
    window.clearTimeout(hoverTimer.current)
    if (!open) return
    if (open === 'pointer') hoverTimer.current = window.setTimeout(close, HOVER_MS)
  }
  useEffect(() => () => window.clearTimeout(hoverTimer.current), [])
  // Hidden, or nothing to show: no list (it does not come back by itself).
  const [wasShown, setWasShown] = useState(shows)
  if (wasShown !== shows) {
    setWasShown(shows)
    if (!shows) setOpen(null)
  }
  // Opened on the turn on screen, its row in view.
  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() =>
      listRef.current?.querySelector(`[data-turn-id="${CSS.escape(highlight)}"]`)?.scrollIntoView({ block: 'nearest' })
    )
    return () => cancelAnimationFrame(frame)
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // ---- commands from the menu, the palette and their keys ----
  const handled = useRef(command)
  useEffect(() => {
    if (command === handled.current) return
    handled.current = command
    if (!command || !active) return
    if (command.command.type === 'go-to-turn') {
      // Once the key that asked is handled: the list's search then takes the caret.
      if (shows) {
        const frame = requestAnimationFrame(() => show('key'))
        return () => cancelAnimationFrame(frame)
      }
    } else step(command.command.offset)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command])

  // ---- layout: under the workspace's launcher when it sits over the rail; ticks from the height left ----
  useLayoutEffect(() => {
    const rail = railRef.current
    const root = rail?.parentElement
    if (!shows || !rail || !root) return
    const measure = () => {
      const box = root.getBoundingClientRect()
      const launcher = document.querySelector('[data-slot="workspace-launcher"]')?.getBoundingClientRect()
      const covers = launcher && launcher.right > box.right - 20 && launcher.left < box.right && launcher.bottom > box.top
      const next = covers ? Math.max(0, Math.round(launcher.bottom - box.top + 8)) : 0
      setTop(next)
      setHeight(Math.max(0, box.height - next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    const launcher = document.querySelector('[data-slot="workspace-launcher"]')
    if (launcher) observer.observe(launcher)
    return () => observer.disconnect()
  })

  if (!shows) return null

  const layout = railTicks(turns.length, height - CHEVRONS - 16)
  const currentIndex = current ? ids.indexOf(current) : -1
  const ticks: ReactNode[] = []
  for (let t = 0; t < layout.ticks; t++) {
    const group = turns.slice(t * layout.per, (t + 1) * layout.per)
    const on = currentIndex !== -1 && Math.floor(currentIndex / layout.per) === t
    ticks.push(
      <span key={t} className="flex items-center justify-end" style={{ height: layout.pitch }}>
        <span className={cn('h-0.5 rounded-full', on ? 'w-3 bg-foreground' : 'w-2 bg-foreground/20', !on && group.every((g) => g.copied) && 'opacity-60')} />
      </span>
    )
  }

  const onRailKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      step(e.key === 'ArrowUp' ? -1 : 1)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onEscape()
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      show('key')
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      e.preventDefault()
      show('key', e.key)
    }
  }

  const onSelect = (id: string) => {
    go(id)
    if (clicked.current) clicked.current = false
    else close()
  }

  return (
    <div
      ref={railRef}
      className="absolute right-0 bottom-0 z-10 flex w-5 items-center justify-center"
      style={{ top }}
      onWheel={(e) => {
        const viewport = viewportOf()
        if (!viewport) return
        // The scroller stops following the end on a wheel of its own: it gets one, then the thread moves.
        viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: e.deltaY }))
        viewport.scrollBy({ top: e.deltaY })
      }}
    >
      <Popover open={!!open} onOpenChange={(next) => (next ? show('key') : close())}>
        <PopoverAnchor asChild>
          <div
            className="group/rail flex flex-col items-center rounded-full py-1 has-focus-visible:ring-2 has-focus-visible:ring-ring/50"
            onPointerEnter={pointerIn}
            onPointerLeave={pointerOut}
          >
            <RailChevron label="Previous turn" onClick={() => step(-1)}>
              <ChevronUpIcon />
            </RailChevron>
            <button
              ref={buttonRef}
              type="button"
              aria-label="Turns"
              aria-haspopup="listbox"
              aria-expanded={!!open}
              className="flex w-5 cursor-pointer flex-col items-end px-1 outline-none"
              onKeyDown={onRailKey}
              // A press leaves the focus where it was (the message box keeps its caret, the list gives it back there).
              onPointerDown={(e) => e.preventDefault()}
              // A click is the pointer's (a list it opens closes when the pointer leaves); Enter and Space are `onRailKey`'s.
              onClick={(e) => e.detail > 0 && show('pointer')}
            >
              <span aria-hidden className="flex w-full flex-col">
                {ticks}
              </span>
            </button>
            <RailChevron label="Next turn" onClick={() => step(1)}>
              <ChevronDownIcon />
            </RailChevron>
          </div>
        </PopoverAnchor>
        <PopoverContent
          side="left"
          sideOffset={6}
          padding="none"
          className="relative w-64"
          onPointerEnter={() => window.clearTimeout(hoverTimer.current)}
          onPointerLeave={pointerOut}
          // The caret in the search, however the list opened: ↑ ↓ and typing work at once.
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            searchRef.current?.focus({ preventScroll: true })
          }}
          // A press on the rail is not outside: the list stays open (its click does not open it again).
          onInteractOutside={(e) => {
            if (railRef.current?.contains(e.target as Node)) e.preventDefault()
          }}
          onEscapeKeyDown={(e) => {
            if (!query) return
            e.preventDefault()
            setQuery('')
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            const back = restore.current
            restore.current = null
            if (back?.isConnected) back.focus({ preventScroll: true })
          }}
        >
          <Command
            shouldFilter={false}
            loop
            value={highlight}
            onValueChange={setHighlight}
            className="p-0"
            // A key after a press that picked nothing: Enter closes the list again.
            onKeyDown={() => {
              clicked.current = false
            }}
          >
            <CommandInput
              ref={searchRef}
              variant="plain"
              placeholder="Search"
              aria-label="Search turns"
              className="pr-12"
              value={query}
              onValueChange={(text) => {
                setQuery(text)
                setHighlight(searchTurns(turns, text)[0]?.turn.id ?? '')
              }}
            />
            <span aria-hidden className="pointer-events-none absolute top-2 right-2 flex gap-0.5">
              <Kbd>
                <ArrowUpIcon />
              </Kbd>
              <Kbd>
                <ArrowDownIcon />
              </Kbd>
            </span>
            <CommandList
              ref={listRef}
              className="max-h-86 p-1"
              onPointerDown={(e) => {
                // Only a press on a row: one on the padding or "No message found" picks nothing.
                clicked.current = !!(e.target as Element).closest('[data-turn-id]')
              }}
            >
              <CommandEmpty>No message found</CommandEmpty>
              {rows.map((row) => (
                <CommandItem
                  key={row.turn.id}
                  value={row.turn.id}
                  data-turn-id={row.turn.id}
                  aria-current={row.turn.id === current ? 'true' : undefined}
                  className={cn(
                    'h-7',
                    row.turn.copied && 'opacity-60'
                  )}
                  onSelect={onSelect}
                >
                  <RowText row={row} current={row.turn.id === current} />
                </CommandItem>
              ))}
            </CommandList>
            <span className="sr-only" aria-live="polite">
              {query ? `${rows.length} ${rows.length === 1 ? 'message' : 'messages'}` : ''}
            </span>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  )
})

/** A chevron above or below the ticks while the rail has the keyboard: one turn up or down. */
function RailChevron({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      className="invisible flex h-4 w-5 items-center justify-center text-muted-foreground group-has-focus-visible/rail:visible hover:text-foreground [&_svg]:size-3"
      // The rail keeps the keyboard.
      onPointerDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

/** A row's line, the matches in the text's colour and weight, "…" first when it starts near a match. */
function RowText({ row, current }: { row: TurnRow; current: boolean }) {
  const parts: ReactNode[] = []
  let at = 0
  for (const [from, to] of row.marks) {
    if (from > at) parts.push(row.text.slice(at, from))
    parts.push(
      <mark key={from} className="bg-transparent font-medium text-foreground">
        {row.text.slice(from, to)}
      </mark>
    )
    at = to
  }
  parts.push(row.text.slice(at))
  return (
    <span className={cn('truncate', current ? 'font-medium' : 'text-muted-foreground group-data-selected/command-item:text-foreground')}>
      {row.start > 0 && '…'}
      {parts}
    </span>
  )
}
