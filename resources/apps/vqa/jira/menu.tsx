import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode, type Ref } from 'react'
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  Popover,
  PopoverAnchor,
  PopoverContent,
  Skeleton,
  toast
} from '@renshi/ui'
import { attachToChat, openUrl, startSession, useChatOnScreen } from '@renshi/app'
import { ArrowDownToLineIcon, ArrowRightIcon, ArrowUpToLineIcon, CheckIcon, CopyIcon, ExternalLinkIcon, LinkIcon, PaperclipIcon, PlayIcon, RotateCwIcon, UserIcon } from 'lucide-react'
import { jira } from './data'
import { ticketItem } from './items'
import { sprintLeft } from './listing'
import { MoveForm, useMover, useTicketUrl } from './moves'
import { asJiraError, attempt, Said, StatusMark, type Loaded } from './parts'
import { undoable, useApp } from './shared'
import { JiraError, type Move, type Planning, type Sprint, type Ticket, type TicketDetail } from './types'

/** What a list that ranks its tickets (the backlog) does with Change sprint, Move to top and Move to bottom. */
export interface Ranked {
  toSprint: (sprint: Sprint | null) => void
  top: () => void
  bottom: () => void
}

/** Where the last ticket menu opened: a move's form or a refusal shows there. */
let opened = { x: 0, y: 0 }

/** The ticket's menu on a right-click, the menu key or Shift+F10 over `children`. `ranked`: the backlog's rows. */
export function TicketContextMenu({ ticket, ranked, children }: { ticket: Ticket; ranked?: Ranked; children: ReactNode }) {
  // By key, not by element: a card that changes column is drawn anew while Jira answers.
  const place = `menu:${ticket.key}`
  const { step, refusal, close, dismiss } = useMover()
  const keepFocus = useRef(false)
  const form = useRef<HTMLDivElement>(null)

  const asking = step?.place === place ? step.asking : undefined
  const said = refusal?.place === place ? refusal.error : undefined
  const anchor = { current: { getBoundingClientRect: () => DOMRect.fromRect({ ...opened, width: 0, height: 0 }) } }

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild onContextMenu={(e) => (opened = { x: e.clientX, y: e.clientY })}>
          {children}
        </ContextMenuTrigger>
        <ContextMenuContent
          className="w-56"
          // The form that follows takes the focus.
          onCloseAutoFocus={(e) => {
            if (!keepFocus.current) return
            e.preventDefault()
            form.current?.querySelector<HTMLElement>('input, textarea, button')?.focus()
          }}
        >
          <Items kit={CONTEXT} ticket={ticket} ranked={ranked} place={place} onForm={() => (keepFocus.current = true)} />
        </ContextMenuContent>
      </ContextMenu>
      <Popover
        open={!!asking || !!said}
        onOpenChange={(open) => {
          if (open) return
          keepFocus.current = false
          if (asking) close()
          else dismiss()
        }}
      >
        <PopoverAnchor virtualRef={anchor} />
        <PopoverContent
          align="start"
          className="max-h-(--radix-popover-content-available-height) w-80 max-w-(--radix-popover-content-available-width) overflow-y-auto"
          ref={form}
          // The menu it comes from lets go of the focus as it closes: that is no reason to close.
          onFocusOutside={(e) => e.preventDefault()}
        >
          {asking ? <MoveForm key={asking.id} ticket={ticket} move={asking} /> : said && <RefusedHere ticket={ticket} error={said} />}
        </PopoverContent>
      </Popover>
    </>
  )
}

/** The same items in a DropdownMenuContent, for a ⋯ (the ticket's page). */
export function TicketMenuItems({ ticket }: { ticket: Ticket }) {
  return <Items kit={DROPDOWN} ticket={ticket} />
}

function RefusedHere({ ticket, error }: { ticket: Ticket; error: JiraError }) {
  const urlOf = useTicketUrl()
  const url = urlOf(ticket.key)
  return (
    <div role="alert" className="flex flex-col gap-2 text-sm">
      <span className="font-medium">{error.message}</span>
      <Said lines={error.said} />
      {url && (
        <Button size="sm" variant="outline" className="self-end" onClick={() => openUrl(url)}>
          <ExternalLinkIcon data-icon="inline-start" />
          Open in Jira
        </Button>
      )}
    </div>
  )
}

/** Refusals of what is not a move: sprint, assignee. */
const sayRefused = (error: JiraError) => toast.error(error.message, { description: error.said.join(' ') || undefined })

// ---- the items, for a context menu or a dropdown ----

interface Kit {
  Item: ComponentType<{ onSelect?: (e: Event) => void; disabled?: boolean; className?: string; children?: ReactNode }>
  Separator: ComponentType
  Sub: ComponentType<{ children?: ReactNode }>
  SubTrigger: ComponentType<{ children?: ReactNode }>
  SubContent: ComponentType<{ className?: string; children?: ReactNode; ref?: Ref<HTMLDivElement>; sideOffset?: number }>
}
const CONTEXT: Kit = { Item: ContextMenuItem, Separator: ContextMenuSeparator, Sub: ContextMenuSub, SubTrigger: ContextMenuSubTrigger, SubContent: ContextMenuSubContent }
const DROPDOWN: Kit = { Item: DropdownMenuItem, Separator: DropdownMenuSeparator, Sub: DropdownMenuSub, SubTrigger: DropdownMenuSubTrigger, SubContent: DropdownMenuSubContent }

/** Asked when the menu opens: what it may offer. */
function useLoaded<T>(load: () => Promise<T>, key: string): Loaded<T> | undefined {
  const [loaded, setLoaded] = useState<Loaded<T>>()
  useEffect(() => {
    let live = true
    void attempt(load).then((l) => live && setLoaded(l))
    return () => {
      live = false
    }
    // The key says what it depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return loaded
}

function Items({
  kit: K,
  ticket,
  ranked,
  place,
  onForm
}: {
  kit: Kit
  ticket: Ticket
  ranked?: Ranked
  place?: string
  onForm?: () => void
}) {
  const { me, patch } = useApp()
  const chat = useChatOnScreen()
  const urlOf = useTicketUrl()
  const { movesOf, run } = useMover()
  const moves = useLoaded(() => movesOf(ticket), `${ticket.key}:${ticket.status.id}`)
  const planning = useLoaded(() => jira.planning(ticket.space), ticket.space)?.value
  // From the ticket's page it carries all the page has.
  const item = ticketItem(ticket, 'description' in ticket ? (ticket as TicketDetail) : undefined)
  const url = urlOf(ticket.key)
  const plans = !!planning?.canPlan && planning.sprints.length > 0
  const ranks = !!ranked && !!planning?.canPlan && planning.ranked

  const pick = (move: Move) => {
    if (move.fields.length) onForm?.()
    run(ticket, move, place)
  }

  const assign = () => {
    if (!me) return
    const was = ticket.assignee
    patch(ticket.id, { assignee: me })
    jira.assign(ticket.key, me.id).then(
      () =>
        undoable(`${ticket.key} is yours`, async () => {
          patch(ticket.id, { assignee: was })
          await jira.assign(ticket.key, was?.id ?? null)
        }),
      (error: unknown) => {
        patch(ticket.id, { assignee: was })
        sayRefused(asJiraError(error))
      }
    )
  }

  const copy = (text: string, said: string) =>
    void navigator.clipboard.writeText(text).then(
      () => toast.success(said),
      () => toast.error('Could not copy')
    )

  return (
    <>
      <K.Item onSelect={() => void startSession(item)}>
        <PlayIcon />
        Start session
      </K.Item>
      {chat && (
        <K.Item onSelect={() => attachToChat(item)}>
          <PaperclipIcon />
          Attach to chat
        </K.Item>
      )}
      <K.Separator />
      <K.Sub>
        <K.SubTrigger>
          <ArrowRightIcon />
          Change status
        </K.SubTrigger>
        <Beside kit={K} className="w-max max-w-96 min-w-56">
          <K.Item disabled className="opacity-100!">
            <StatusMark status={ticket.status} />
            <span className="truncate">{ticket.status.name}</span>
            <CheckIcon className="ml-auto" />
          </K.Item>
          <K.Separator />
          <MoveItems kit={K} moves={moves} onPick={pick} />
        </Beside>
      </K.Sub>
      {plans && <SprintItems kit={K} ticket={ticket} planning={planning} onPick={(to) => (ranked ? ranked.toSprint(to) : toSprint(to))} />}
      {me && ticket.assignee?.id !== me.id && (
        <K.Item onSelect={assign}>
          <UserIcon />
          Assign to me
        </K.Item>
      )}
      {ranks && (
        <>
          <K.Separator />
          <K.Item onSelect={ranked.top}>
            <ArrowUpToLineIcon />
            Move to top
          </K.Item>
          <K.Item onSelect={ranked.bottom}>
            <ArrowDownToLineIcon />
            Move to bottom
          </K.Item>
        </>
      )}
      <K.Separator />
      <K.Item onSelect={() => copy(ticket.key, `Copied ${ticket.key}`)}>
        <CopyIcon />
        Copy key
      </K.Item>
      {url && (
        <>
          <K.Item onSelect={() => copy(url, 'Link copied')}>
            <LinkIcon />
            Copy link
          </K.Item>
          <K.Item onSelect={() => openUrl(url)}>
            <ExternalLinkIcon />
            Open in Jira
          </K.Item>
        </>
      )}
    </>
  )

  /** Out of a list that ranks: the sprint changes, the rank stays Jira's. */
  function toSprint(to: Sprint | null) {
    const sprints = planning?.sprints ?? []
    const from = sprints.find((s) => ticket.sprintIds.includes(s.id)) ?? null
    if (from?.id === to?.id) return
    const was = ticket.sprintIds
    const ended = was.filter((id) => !sprints.some((s) => s.id === id))
    patch(ticket.id, { sprintIds: to ? [...ended, to.id] : ended })
    jira.toSprint(ticket.key, ticket.space, to?.id ?? null).then(
      () =>
        undoable(`${ticket.key} moved to ${to?.name ?? 'the backlog'}`, async () => {
          patch(ticket.id, { sprintIds: was })
          await jira.toSprint(ticket.key, ticket.space, from?.id ?? null)
        }),
      (error: unknown) => {
        patch(ticket.id, { sprintIds: was })
        const e = asJiraError(error)
        sayRefused(e.kind === 'refused' ? new JiraError('refused', `Jira refused to move ${ticket.key} to ${to?.name ?? 'the backlog'}.`, e.said) : e)
      }
    )
  }
}

/** The moves the workflow allows from here, with what each asks. */
function MoveItems({ kit: K, moves, onPick }: { kit: Kit; moves?: Loaded<Move[]>; onPick: (move: Move) => void }) {
  if (!moves)
    return (
      <div className="flex flex-col gap-2 p-2">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-4 w-56" />
      </div>
    )
  if (moves.error) return <p className="px-2 py-1 text-sm text-destructive">{moves.error.message}</p>
  if (!moves.value.length) return <p className="px-2 py-1 text-sm text-muted-foreground">No move is open to you from here</p>
  return moves.value.map((m) => (
    <K.Item key={m.id} onSelect={() => onPick(m)}>
      <StatusMark status={m.to} />
      <span className="shrink-0">
        {m.name}
        {m.name !== m.to.name && <span className="text-muted-foreground"> → {m.to.name}</span>}
      </span>
      <span className="ml-auto truncate pl-3 text-xs text-muted-foreground">{asks(m)}</span>
    </K.Item>
  ))
}

const asks = (move: Move) =>
  move.fields.some((f) => f.input === 'unsupported') ? 'opens Jira' : move.fields.length > 0 && `asks ${move.fields.map((f) => f.name).join(', ')}`

/** A submenu beside its menu, or over it when neither side has room (a narrow pane). */
function Beside({ kit: K, className, children }: { kit: Kit; className: string; children: ReactNode }) {
  const [offset, setOffset] = useState(0)
  const fit = useCallback((sub: HTMLDivElement | null) => {
    const menu = sub && document.querySelector(`[aria-controls="${sub.id}"]`)?.closest('[role="menu"]')
    if (!sub || !menu) return
    const box = menu.getBoundingClientRect()
    const room = Math.max(window.innerWidth - box.right, box.left) - 8
    setOffset(Math.min(0, room - sub.offsetWidth))
  }, [])
  return (
    <K.SubContent ref={fit} sideOffset={offset} className={className}>
      {children}
    </K.SubContent>
  )
}

/** The space's running and coming sprints, then Backlog; the ticket's own ticked. */
function SprintItems({ kit: K, ticket, planning, onPick }: { kit: Kit; ticket: Ticket; planning: Planning; onPick: (sprint: Sprint | null) => void }) {
  const current = planning.sprints.find((s) => ticket.sprintIds.includes(s.id))
  const mark = (on: boolean, hint?: string) => (on ? <CheckIcon className="ml-auto" /> : <span className="ml-auto pl-3 text-xs text-muted-foreground">{hint}</span>)
  return (
    <K.Sub>
      <K.SubTrigger>
        <RotateCwIcon />
        Change sprint
      </K.SubTrigger>
      <Beside kit={K} className="w-60">
        {planning.sprints.map((s) => (
          <K.Item key={s.id} onSelect={() => s.id !== current?.id && onPick(s)}>
            <span className="truncate">{s.name}</span>
            {mark(s.id === current?.id, sprintLeft(s))}
          </K.Item>
        ))}
        <K.Separator />
        <K.Item onSelect={() => current && onPick(null)}>
          Backlog
          {mark(!current)}
        </K.Item>
      </Beside>
    </K.Sub>
  )
}
