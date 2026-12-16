import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowUpRightIcon, CheckIcon, ChevronRightIcon, CircleAlertIcon, CircleXIcon, RefreshCwIcon, SearchIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renshi/design/components/input-group'
import { Spinner } from '@renshi/design/components/spinner'
import type { ChatId } from '../../../shared/core/ids'
import type { ProviderId } from '../../../shared/core/agents'
import { AppMark } from '@/components/AppMark'
import { useSettings } from '@/hooks/use-settings'
import { ignore, showError } from '@/lib/report'
import { cn } from '@/lib/utils'
import { AGENT_NAMES } from '../../agents/shared'
import { AppLogo, AppViewLogo } from '../../apps/renderer'
import type { ChatMcpServers, McpServerRow } from '../shared'
import { mcpServersClient } from './client'
import { McpServerCard } from './McpServerCard'
import { cardBeside, cardTop, describe, destinationOf, inOrder, letterName, matching, openFailure, SEARCH_FROM, statusOf, whileChecking, withoutProjectFiles, type Glyph } from './view'

const CARD_DELAY_MS = 150

const GLYPHS: Record<Glyph, typeof CheckIcon> = { ok: CheckIcon, warning: CircleAlertIcon, failed: CircleXIcon }
const GLYPH_COLORS: Record<Glyph, string> = { ok: 'text-success', warning: 'text-warning', failed: 'text-destructive' }

/** The open list: each server's status, and on the row pointed at or focused, where its click goes. */
export function McpServerList({
  chatId,
  provider,
  list,
  pane,
  onSettings,
  onOpenFile,
  onClose
}: {
  chatId: ChatId
  provider: ProviderId
  list: ChatMcpServers
  /** The chat pane: a card beside the list stays in it. */
  pane?: Element
  onSettings: (page: 'profiles' | `app:${string}`, target: string) => void
  /** Absent while nothing can show it (a draft session has no Files tab): those rows open nothing. */
  onOpenFile?: (path: string) => void
  onClose: () => void
}) {
  const [order] = useState(() => list.servers.map((s) => s.id))
  const [search, setSearch] = useState('')
  const [checking, setChecking] = useState(false)
  const [opening, setOpening] = useState<string>()
  /** The row under the pointer, else the one with the keyboard's focus. */
  const [pointed, setPointed] = useState<string>()
  const [focused, setFocused] = useState<string>()
  const root = useRef<HTMLDivElement>(null)
  const servers = onOpenFile ? list.servers : withoutProjectFiles(list.servers)
  const rows = inOrder(checking ? whileChecking(servers) : servers, order)
  const shown = matching(rows, search)
  const searchable = list.servers.length >= SEARCH_FROM
  const active = shown.find((row) => row.id === (pointed ?? focused))

  useEffect(() => {
    const target = root.current?.querySelector<HTMLElement>('input') ?? root.current
    target?.focus({ preventScroll: true })
  }, [])

  const { canCheck } = list
  const check = useCallback(() => {
    if (!canCheck) return
    setChecking(true)
    mcpServersClient
      .check(chatId, true)
      .catch(ignore)
      .finally(() => setChecking(false))
  }, [chatId, canCheck])
  // Back from the browser or the editor: the servers that were not connected are tried again.
  useEffect(() => {
    const leave = () => setPointed(undefined)
    window.addEventListener('focus', check)
    window.addEventListener('blur', leave)
    return () => {
      window.removeEventListener('focus', check)
      window.removeEventListener('blur', leave)
    }
  }, [check])

  const go = (row: McpServerRow) => {
    const { place } = row
    if (!place || opening) return
    switch (place.kind) {
      case 'app':
        onClose()
        return onSettings(`app:${place.installation}`, 'tab:tools')
      case 'profile':
        onClose()
        return onSettings('profiles', `profile:${place.profile}`)
      case 'project-file':
        onClose()
        return onOpenFile?.(place.path)
      default:
        // Out of Renshi: the list waits here for the user to come back.
        setOpening(row.id)
        mcpServersClient
          .open(chatId, row.id)
          .catch((err: unknown) => showError(openFailure(row), err))
          .finally(() => setOpening(undefined))
    }
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const buttons = [...(root.current?.querySelectorAll<HTMLElement>('[data-mcp-row]') ?? [])]
    const at = buttons.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'ArrowDown' ? buttons[at + 1] : at > 0 ? buttons[at - 1] : at === 0 ? root.current?.querySelector<HTMLElement>('input') : undefined
    e.preventDefault()
    setPointed(undefined)
    next?.focus()
  }

  return (
    <div ref={root} tabIndex={-1} className="flex min-h-0 flex-col outline-none" onKeyDown={onKeyDown}>
      <div className="flex h-8 shrink-0 items-center gap-1.5 pr-0.5 pl-2">
        <span className="font-medium">MCP servers</span>
        {searchable && <span className="text-xs text-muted-foreground tabular-nums">{list.servers.length}</span>}
        <span className="flex-1" />
        {!list.started && <span className="pr-1.5 text-xs text-muted-foreground">Not started</span>}
        {canCheck && (
          <Button variant="quiet" size="icon-xs" aria-label="Check again" aria-busy={checking} onClick={check}>
            <RefreshCwIcon className={cn('size-3.5', checking && 'animate-spin')} />
          </Button>
        )}
      </div>
      {searchable && (
        <InputGroup className="mx-1 mb-1 h-8 w-auto shrink-0">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput aria-label="Search" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        </InputGroup>
      )}
      {/* 13 rows, then it scrolls. */}
      <div className="flex max-h-104 min-h-0 flex-col overflow-y-auto" onScroll={() => setPointed(undefined)}>
        {shown.map((row, i) => (
          <Row
            key={row.id}
            row={row}
            active={row.id === active?.id}
            opening={row.id === opening}
            tabbable={row.id === focused || (!shown.some((r) => r.id === focused) && i === 0)}
            onPoint={setPointed}
            onFocusRow={setFocused}
            onGo={() => go(row)}
          />
        ))}
        {!shown.length && <p className="flex h-8 shrink-0 items-center px-2 text-muted-foreground">{search ? 'No match' : 'No MCP servers'}</p>}
      </div>
      {list.unseen && <p className="shrink-0 px-2 pt-1 pb-1.5 text-xs text-muted-foreground">{AGENT_NAMES[provider]}&apos;s own servers are not shown</p>}
      {active?.reason && <Card key={active.id} row={active} list={root} pane={pane} />}
    </div>
  )
}

function Row({
  row,
  active,
  opening,
  tabbable,
  onPoint,
  onFocusRow,
  onGo
}: {
  row: McpServerRow
  active: boolean
  opening: boolean
  tabbable: boolean
  onPoint: (id: string | undefined) => void
  onFocusRow: (id: string | undefined) => void
  onGo: () => void
}) {
  const description = useId()
  const status = statusOf(row)
  // A server being checked says so, even under the pointer.
  const destination = active && row.place && row.status !== 'checking' ? destinationOf(row.place) : undefined
  const Glyph = status.glyph && GLYPHS[status.glyph]
  const Arrow = destination?.leaves ? ArrowUpRightIcon : ChevronRightIcon
  const off = row.status === 'not-used' && 'opacity-55'
  const words = describe(row)
  return (
    <button
      type="button"
      data-mcp-row={row.id}
      tabIndex={tabbable ? 0 : -1}
      aria-label={[row.name, row.app, status.word].filter(Boolean).join(', ')}
      aria-describedby={words ? description : undefined}
      aria-disabled={!row.place}
      className={cn(
        'flex h-8 w-full shrink-0 items-center gap-2 rounded-md px-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        active && row.place && 'bg-muted',
        !row.place && 'cursor-default'
      )}
      // Moved, not entered: a list that opens or scrolls under a still pointer points at nothing.
      onPointerMove={() => !active && onPoint(row.id)}
      onPointerLeave={() => onPoint(undefined)}
      onFocus={(e) => e.currentTarget.matches(':focus-visible') && !('pointer' in document.documentElement.dataset) && onFocusRow(row.id)}
      onBlur={() => onFocusRow(undefined)}
      onClick={onGo}
    >
      <Logo row={row} className={cn(off)} />
      <span className={cn('min-w-0 flex-1 truncate', off)}>
        {row.name}
        {row.app && <span className="text-muted-foreground"> · {row.app}</span>}
      </span>
      <span className={cn('shrink-0 text-xs tabular-nums', destination ? 'text-foreground' : 'text-muted-foreground')}>{destination?.word ?? status.word}</span>
      {opening ? (
        <Spinner className="size-3.5" />
      ) : destination ? (
        <Arrow className="size-3.5 shrink-0" />
      ) : (
        Glyph && status.glyph && <Glyph className={cn('size-3.5 shrink-0', GLYPH_COLORS[status.glyph])} />
      )}
      {words && (
        <span id={description} className="hidden">
          {words}
        </span>
      )}
    </button>
  )
}

/** Who answers for a server: Renshi's mark, the app's logo, or a letter for the user's own. */
function Logo({ row, className }: { row: McpServerRow; className?: string }) {
  const { apps } = useSettings()
  const installation = row.installation && apps.find((a) => a.id === row.installation)
  if (row.owner === 'renshi') return <AppMark className={cn('size-4', className)} />
  if (installation) return <AppViewLogo installation={installation} className={className} />
  return <AppLogo name={letterName(row.name)} className={className} />
}

/** The card of the row pointed at or focused, after a moment on it: drawn out of sight first, its place depends on its height. */
function Card({ row, list, pane }: { row: McpServerRow; list: { current: HTMLElement | null }; pane?: Element }) {
  const [beside, setBeside] = useState<boolean>()
  const [top, setTop] = useState<number>()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const timer = setTimeout(() => {
      const popover = list.current?.parentElement?.getBoundingClientRect()
      if (popover) setBeside(cardBeside(popover.left, pane?.getBoundingClientRect().left ?? 0))
    }, CARD_DELAY_MS)
    return () => clearTimeout(timer)
  }, [list, pane, row.id])
  useLayoutEffect(() => {
    const card = box.current?.firstElementChild
    const popover = list.current?.parentElement?.getBoundingClientRect()
    const at = list.current?.querySelector(`[data-mcp-row="${CSS.escape(row.id)}"]`)?.getBoundingClientRect()
    if (beside === undefined || !card || !popover || !at) return
    setTop(cardTop(beside, card.getBoundingClientRect().height, at, popover.top, window.innerHeight) - popover.top)
  }, [beside, list, row])
  return <div ref={box}>{beside !== undefined && <McpServerCard row={row} beside={beside} top={top} />}</div>
}
