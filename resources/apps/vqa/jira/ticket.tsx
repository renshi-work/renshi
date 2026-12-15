import { useEffect, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  AppToolbar,
  Badge,
  Button,
  cn,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Skeleton
} from '@renshi/ui'
import { attachToChat, draggable, openUrl, setTitle, startSession, useChatOnScreen, useEmbedded, useQuery, useStored } from '@renshi/app'
import { ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, ExternalLinkIcon, MoreHorizontalIcon, PaperclipIcon, PlayIcon, PlusIcon } from 'lucide-react'
import { ActivitySection } from './activity'
import { AdfView, Attachments, CriteriaView, Link } from './adf-view'
import { jira } from './data'
import { ticketItem, ticketPath } from './items'
import { shortcutKey } from './listing'
import { TicketContextMenu, TicketMenuItems } from './menu'
import { Refusal, StatusButton, useMover } from './moves'
import { attempt, PersonMark, StatusMark, Trouble, TypeMark, when, type TicketLinkState } from './parts'
import { SessionsSection } from './sessions'
import { useApp } from './shared'
import type { FieldValue, Status, Ticket, TicketDetail } from './types'

/** What Start session offers, by kind of ticket: its name, and the words after the ticket in the message. */
const STARTS = {
  bug: [
    ['Verify the fix', 'Verify that this is fixed on the test environment, following its steps.'],
    ['Reproduce it', 'Reproduce this bug and record what you see.'],
    ['Write a test for it', 'Write an automated test that fails while this bug exists.']
  ],
  other: [
    ['Test it', 'Test this against its acceptance criteria and report each one.'],
    ['Write test cases', 'Draft test cases for this from its acceptance criteria.'],
    ['Review the criteria', 'Review its acceptance criteria: what is missing or cannot be tested?']
  ]
}

/** The tickets opened since the app started: one comes back at once, and refreshes quietly. */
const seen = new Map<string, { value: TicketDetail; at: number }>()

/**
 * `/tickets/:key`: one ticket. Previous / next step through the list it was opened from (the link's history state
 * carries it); Esc goes back. `?comment=<id>` outlines that comment.
 */
export function TicketPage() {
  const { key = '' } = useParams()
  const navigate = useNavigate()
  const embedded = useEmbedded()
  const from = (useLocation().state as TicketLinkState)?.list
  const { patched, setFocus } = useApp()
  const { done } = useMover()
  const [recent, setRecent, recentRead] = useStored<string[]>('recent', [])

  // Kept for the installation's other pages (a view in a session shows it at once), asked again each time.
  const load = useQuery(
    async () => {
      const result = await attempt(() => jira.ticket(key))
      if (!result.error) seen.set(key, result)
      return { key, error: result.error, result: result.error ? undefined : result }
    },
    [key, done],
    { key: 'ticket' }
  )
  const answer = load.data?.key === key ? load.data : undefined
  // It does not exist, or the user may not see it. Offline, the last one read stays readable.
  const missing = answer?.error?.kind === 'missing'
  const error = missing ? undefined : answer?.error
  const last = missing ? undefined : (answer?.result ?? seen.get(key))
  const ticket = last && patched(last.value)

  // Its own key: a ticket moved to another space answers to the old one too.
  const own = ticket?.key
  useEffect(() => {
    if (!own) return
    setFocus(own)
    if (recentRead && recent[0] !== own) setRecent([own, ...recent.filter((k) => k !== own)].slice(0, 20))
    // Once per ticket opened: not again when another page of the app opens one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [own, recentRead])

  const title = ticket ? `${ticket.key} ${ticket.title}` : key
  useEffect(() => void setTitle(title), [title])

  // "This item can't be opened", over the page. A kept answer shows before this page asks again: thrown then, the page
  // would never ask, and Try again would find the same answer.
  const [asked, setAsked] = useState<string>()
  useEffect(() => setAsked(key), [key])
  if (missing && asked === key && !load.loading) throw new Response(null, { status: 404 })

  // Stepping replaces the page (no Back step per ticket) and keeps the list it came from.
  const index = from ? from.keys.indexOf(key) : -1
  const step = (by: number) => {
    const other = index >= 0 ? from?.keys[index + by] : undefined
    return other ? () => void navigate(ticketPath(other), { replace: true, state: { list: from } }) : undefined
  }
  const prev = step(-1)
  const next = step(1)

  // In Notifications the keys are the list's.
  useEffect(() => {
    if (embedded) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !shortcutKey(e)) return
      if (e.key === 'j') next?.()
      else if (e.key === 'k') prev?.()
      else if (e.key === 'Escape') void (from ? navigate(-1) : navigate('/'))
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AppToolbar>
        <div className="@container flex min-w-0 flex-1 items-center gap-1.5">
          {from && index >= 0 && (
            <>
              <Button size="icon-sm" variant="ghost" aria-label="Previous ticket" disabled={!prev} onClick={prev}>
                <ChevronUpIcon />
              </Button>
              <Button size="icon-sm" variant="ghost" aria-label="Next ticket" disabled={!next} onClick={next}>
                <ChevronDownIcon />
              </Button>
            </>
          )}
          {ticket && <Crumb ticket={ticket} />}
          {from && index >= 0 && (
            <span className="ml-auto hidden shrink-0 pl-2 text-xs text-muted-foreground tabular-nums @lg:inline">
              {index + 1} / {from.keys.length} in {from.name}
            </span>
          )}
        </div>
        {ticket && <Actions ticket={ticket} />}
      </AppToolbar>
      {ticket ? (
        <Page ticket={ticket} reload={load.reload} trouble={error && <Trouble error={error} stale={last.at} onRetry={load.reload} />} />
      ) : error ? (
        <div className="flex flex-1 flex-col p-4">
          <Trouble error={error} onRetry={load.reload} />
        </div>
      ) : (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      )}
    </div>
  )
}

/** The toolbar's right side: hand the ticket to an agent, then the rest, in the ticket's menu. */
function Actions({ ticket }: { ticket: TicketDetail }) {
  const chat = useChatOnScreen()
  const item = ticketItem(ticket, ticket)
  return (
    <>
      {chat ? (
        <Button size="sm" onClick={() => attachToChat(item)}>
          <PaperclipIcon data-icon="inline-start" />
          Attach to chat
        </Button>
      ) : (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm">
                <PlayIcon data-icon="inline-start" />
                Start session
                <ChevronDownIcon data-icon="inline-end" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>New session on {ticket.key}</DropdownMenuLabel>
              {STARTS[isBug(ticket) ? 'bug' : 'other'].map(([name, prompt]) => (
                <DropdownMenuItem key={name} onSelect={() => void startSession(item, { prompt })}>
                  <PlayIcon />
                  {name}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void startSession(item)}>
                <PlusIcon />
                Just open a session
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="icon-sm" variant="ghost" aria-label="Open in Jira" onClick={() => openUrl(ticket.url)}>
            <ExternalLinkIcon />
          </Button>
        </>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label="More">
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <TicketMenuItems ticket={ticket} />
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

/** Where it sits and what it is: its parent, its type and its key, in the toolbar so the key stays in sight. */
function Crumb({ ticket }: { ticket: TicketDetail }) {
  const navigate = useNavigate()
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      {ticket.parent && (
        <>
          <button type="button" className="min-w-0 truncate hover:text-foreground" onClick={() => ticket.parent && void navigate(ticketPath(ticket.parent.key))}>
            {ticket.parent.title}
          </button>
          <ChevronRightIcon className="size-3 shrink-0" />
        </>
      )}
      <TicketContextMenu ticket={ticket}>
        {/* The ticket itself, dragged onto a chat's message box. */}
        <span className="flex shrink-0 cursor-grab items-center gap-1.5" {...draggable(ticketItem(ticket, ticket))}>
          <TypeMark type={ticket.type} className="size-3.5" />
          {ticket.type.name}
          <span className="font-mono">{ticket.key}</span>
        </span>
      </TicketContextMenu>
    </div>
  )
}

const isBug = (ticket: TicketDetail) => ticket.type.kind === 'bug' || /incident/i.test(ticket.type.name)

const Section = ({ title, from, children }: { title: string; from?: string; children: ReactNode }) => (
  <section className="flex min-w-0 flex-col gap-2">
    <h3 className="flex items-baseline gap-2 text-xs font-medium text-muted-foreground">
      {title}
      {from && <span className="truncate font-normal opacity-75">{from}</span>}
    </h3>
    {children}
  </section>
)

const Fact = ({ label, children }: { label?: string; children: ReactNode }) => (
  <span className="inline-flex min-w-0 items-center gap-1.5">
    {label && <span className="opacity-75">{label}</span>}
    <span className={cn('flex min-w-0 items-center gap-1.5', label && 'text-foreground')}>{children}</span>
  </span>
)

/** Ordered for someone who must check the work. One column when the pane is narrow. */
function Page({ ticket, reload, trouble }: { ticket: TicketDetail; reload: () => void; trouble?: ReactNode }) {
  const marked = useSearchParams()[0].get('comment')
  const linked = useApp().sessions.get(ticket.id) ?? []
  const related = useRelated(ticket)
  const { url, attachments, brief, description } = ticket

  return (
    <div className="@container min-h-0 flex-1">
      <div className="flex h-full flex-col overflow-y-auto @3xl:flex-row @3xl:overflow-hidden">
        <div className="min-w-0 p-4 @3xl:flex-1 @3xl:overflow-y-auto @3xl:px-7 @3xl:pt-5 @3xl:pb-10">
          <div className="mx-auto flex max-w-3xl flex-col gap-5">
            {trouble}
            <header className="flex flex-col gap-2">
              <TicketContextMenu ticket={ticket}>
                <h2 className="self-start text-base font-semibold wrap-break-word">{ticket.title}</h2>
              </TicketContextMenu>
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs text-muted-foreground">
                <StatusButton ticket={ticket} />
                <Fact>
                  <PersonMark person={ticket.assignee} />
                  {ticket.assignee?.name ?? 'Unassigned'}
                </Fact>
                {ticket.priority && <Fact label="Priority">{ticket.priority}</Fact>}
              </div>
            </header>
            <Refusal ticket={ticket} url={url} />
            {brief && (
              <Section title={brief.kind === 'criteria' ? 'Acceptance criteria' : 'Steps to reproduce'} from={brief.from}>
                {brief.kind === 'criteria' ? <CriteriaView doc={brief.body} url={url} attachments={attachments} /> : <AdfView doc={brief.body} url={url} attachments={attachments} />}
              </Section>
            )}
            {(description || !brief) && (
              <Section title="Description">
                {description ? <AdfView doc={description} url={url} attachments={attachments} /> : <span className="text-sm text-muted-foreground">No description</span>}
              </Section>
            )}
            {attachments.length > 0 && (
              <Section title="Attachments">
                <Attachments files={attachments} />
              </Section>
            )}
            {ticket.subtasks.length > 0 && (
              <Section title="Sub-tasks">
                <div className="flex flex-col divide-y overflow-hidden rounded-lg border">
                  {ticket.subtasks.map((t) => (
                    <Related key={t.key} ref_={t} ticket={related.get(t.key)} />
                  ))}
                </div>
              </Section>
            )}
            <ActivitySection key={ticket.key} ticket={ticket} marked={marked} reload={reload} />
          </div>
        </div>
        <aside className="flex flex-col gap-6 border-t px-4 pt-5 pb-7 @3xl:w-76 @3xl:shrink-0 @3xl:overflow-y-auto @3xl:border-t-0 @3xl:border-l @3xl:px-5">
          <SessionsSection ticket={ticket} linked={linked} />
          <Panel ticket={ticket} related={related} />
        </aside>
      </div>
    </div>
  )
}

/** The sub-tasks and linked tickets as tickets, read after the page shows: their rows then get the ticket's menu. */
function useRelated(ticket: TicketDetail): Map<string, Ticket> {
  const { patched } = useApp()
  const keys = [...new Set([...ticket.subtasks, ...ticket.links].map((t) => t.key))]
  const found = useQuery(() => (keys.length ? jira.byKeys(keys) : Promise.resolve([])), [keys.join()])
  return new Map((found.data ?? []).map((t) => [t.key, patched(t)]))
}

/** A sub-task: its type, key, title, status and who has it. */
function Related({ ref_, ticket }: { ref_: { key: string; title: string; status: Status }; ticket?: Ticket }) {
  const navigate = useNavigate()
  const row = (
    <button type="button" className="flex h-8 items-center gap-2.5 px-2.5 text-left text-sm hover:bg-muted/50" onClick={() => void navigate(ticketPath(ref_.key))}>
      {ticket && <TypeMark type={ticket.type} className="size-3.5" />}
      <span className="shrink-0 font-mono text-xs text-muted-foreground">{ref_.key}</span>
      <span className="truncate">{ticket?.title ?? ref_.title}</span>
      <StatusWord status={ticket?.status ?? ref_.status} />
      {ticket && <PersonMark person={ticket.assignee} />}
    </button>
  )
  return ticket ? <TicketContextMenu ticket={ticket}>{row}</TicketContextMenu> : row
}

const StatusWord = ({ status }: { status: Status }) => (
  <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
    <StatusMark status={status} />
    <span className="hidden @md:inline">{status.name}</span>
  </span>
)

/** Jira's own fields as Jira orders them; the others follow. */
const FIRST = ['fixVersions', 'versions', 'components']

type Row = { name: string; value: ReactNode }

/**
 * The fields that hold a value, label on the left: Jira's own (Details), the company's (More fields), then Links. The
 * dates are one quiet line at the bottom, beside the empty fields.
 */
function Panel({ ticket, related }: { ticket: TicketDetail; related: Map<string, Ticket> }) {
  const navigate = useNavigate()
  const open = (key: string) => void navigate(ticketPath(key))
  const sprint = ticket.fields.find((f) => f.name === 'Sprint' && f.standard)
  const standard = ticket.fields.filter((f) => f.standard && f !== sprint).sort((a, b) => rank(a.id) - rank(b.id))
  const valueOf = (f: FieldValue): ReactNode =>
    f.person ? <Person person={f.person} /> : f.chips ? <Chips values={f.chips} /> : <Link href={f.value}>{f.value}</Link>
  const details: Row[] = [
    ticket.reporter && { name: 'Reporter', value: <Person person={ticket.reporter} /> },
    sprint && { name: 'Sprint', value: sprint.value },
    ticket.points !== undefined && { name: 'Story points', value: ticket.points },
    ticket.parent && {
      name: 'Parent',
      value: (
        <button type="button" className="text-left hover:underline" onClick={() => ticket.parent && open(ticket.parent.key)}>
          {ticket.parent.title}
        </button>
      )
    },
    ...standard.map((f) => ({ name: f.name, value: valueOf(f) })),
    ticket.labels.length > 0 && { name: 'Labels', value: <Chips values={ticket.labels} /> }
  ].filter((r): r is Row => !!r)
  const more = ticket.fields.filter((f) => !f.standard).map((f) => ({ name: f.name, value: valueOf(f) }))

  return (
    <>
      {details.length > 0 && (
        <PanelSection title="Details">
          <Rows rows={details} />
        </PanelSection>
      )}
      {more.length > 0 && (
        <PanelSection title="More fields">
          <Rows rows={more} />
        </PanelSection>
      )}
      {ticket.links.length > 0 && (
        <PanelSection title="Links">
          <div className="flex flex-col gap-2.5">
            {ticket.links.map((l) => {
              const linked = related.get(l.key)
              const row = (
                <button key={`${l.label}${l.key}`} type="button" className="flex flex-col items-start gap-px text-left text-sm" onClick={() => open(l.key)}>
                  <span className="text-xs text-muted-foreground">{l.label}</span>
                  <span className="wrap-break-word hover:underline">
                    <span className="font-mono text-xs text-muted-foreground">{l.key}</span> {linked?.title ?? l.title}
                  </span>
                </button>
              )
              return linked ? (
                <TicketContextMenu key={`${l.label}${l.key}`} ticket={linked}>
                  {row}
                </TicketContextMenu>
              ) : (
                row
              )
            })}
          </div>
        </PanelSection>
      )}
      <div className="flex flex-col gap-2 border-t pt-3.5 text-xs text-muted-foreground">
        {ticket.empty.length > 0 && (
          <Collapsible>
            <CollapsibleTrigger className="group flex items-center gap-1.5 hover:text-foreground">
              <ChevronRightIcon className="size-3 transition-transform group-data-[state=open]:rotate-90" />
              {ticket.empty.length === 1 ? '1 empty field' : `${ticket.empty.length} empty fields`}
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-2 pl-4.5">{ticket.empty.join(', ')}</CollapsibleContent>
          </Collapsible>
        )}
        <span>
          Created {when(ticket.created)} · Updated {when(ticket.updated)}
        </span>
      </div>
    </>
  )
}

const rank = (id: string) => (FIRST.includes(id) ? FIRST.indexOf(id) : FIRST.length)

const PanelSection = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex min-w-0 flex-col gap-1.5">
    <h3 className="text-xs font-medium">{title}</h3>
    {children}
  </section>
)

function Rows({ rows }: { rows: Row[] }) {
  return (
    <dl className="flex flex-col text-sm">
      {rows.map((r, i) => (
        <div key={i} className="flex gap-3 py-1.5">
          <dt className="w-26 shrink-0 wrap-break-word text-muted-foreground">{r.name}</dt>
          <dd className="max-h-40 min-w-0 flex-1 overflow-y-auto wrap-anywhere whitespace-pre-line">{r.value}</dd>
        </div>
      ))}
    </dl>
  )
}

const Person = ({ person }: { person: { id: string; name: string } }) => (
  <span className="inline-flex items-center gap-2">
    <PersonMark person={person} />
    {person.name}
  </span>
)

const Chips = ({ values }: { values: string[] }) => (
  <span className="flex flex-wrap gap-1">
    {values.map((v) => (
      <Badge key={v} variant="secondary" className="font-normal">
        {v}
      </Badge>
    ))}
  </span>
)
