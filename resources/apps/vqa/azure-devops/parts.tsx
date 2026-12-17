import { useEffect, useState, type ReactNode } from 'react'
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Avatar,
  AvatarFallback,
  cn,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Spinner
} from '@renshi/ui'
import { currentProject, openAppSettings, server, useStored } from '@renshi/app'
import { format, isThisYear, isToday } from 'date-fns'
import {
  BookmarkIcon,
  BugIcon,
  CircleAlertIcon,
  CircleMinusIcon,
  CircleUserIcon,
  ClipboardCheckIcon,
  CrownIcon,
  DiamondIcon,
  ListIcon,
  OctagonAlertIcon,
  SearchIcon,
  SignalHighIcon,
  SignalIcon,
  SignalLowIcon,
  SignalMediumIcon,
  SquareCheckIcon,
  TriangleAlertIcon,
  TrophyIcon,
  ZapIcon
} from 'lucide-react'
import { NOT_CONNECTED } from './client'
import { initials, type NameStyle } from './names'
import type { ListSearch } from './list-search'
import { AdoError, toneOf, type ItemType, type Person, type State } from './types'
import { Button, CommandGroup } from './ui'

/**
 * The history state of a link to a work item: the list it is opened from, for previous / next, and (opened from a view)
 * that view's path, where the work item's page goes back to show it in the side panel.
 */
export type ItemLinkState = { list: { name: string; ids: number[]; path?: string } } | null

/** A load that keeps Azure DevOps' error whole (useQuery only keeps its message), and when it started. */
export type Loaded<T> = { value: T; at: number; error?: undefined } | { error: AdoError; value?: undefined }
export async function attempt<T>(load: () => Promise<T>): Promise<Loaded<T>> {
  const at = Date.now()
  try {
    return { value: await load(), at }
  } catch (error) {
    return { error: asAdoError(error) }
  }
}

export const asAdoError = (error: unknown) => (error instanceof AdoError ? error : new AdoError('other', error instanceof Error ? error.message : String(error)))

/** Azure DevOps' refusal in its own words, under ours: for a toast. */
export const sayRefused = (error: unknown) => {
  const e = asAdoError(error)
  return { message: e.message, description: e.said.join(' ') || undefined }
}

const TYPES = { bug: BugIcon, story: BookmarkIcon, task: SquareCheckIcon, feature: TrophyIcon, epic: CrownIcon, issue: ZapIcon, test: ClipboardCheckIcon, other: DiamondIcon }

export function TypeMark({ type, className }: { type: ItemType; className?: string }) {
  const Icon = TYPES[type.kind]
  return <Icon aria-label={type.name} className={cn('size-4 shrink-0 text-muted-foreground', className)} />
}

/** Azure DevOps' priorities and severities, when the type does not list its own (a list's rows never know it). */
export const PRIORITIES = ['1', '2', '3', '4']
export const SEVERITIES = ['1 - Critical', '2 - High', '3 - Medium', '4 - Low']
/**
 * How high a value stands among those its type allows, 0 to 3: 3 for the first (1, or 1 - Critical, by Azure DevOps'
 * default), 0 for the last, however many a process lists. -1 for a value the list does not hold.
 */
function levelOf(value: string, values: string[]) {
  const ranked = [...values].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  const at = ranked.indexOf(value)
  if (at < 0) return -1
  return ranked.length < 2 ? 3 : 3 - Math.round((at * 3) / (ranked.length - 1))
}

/** A priority's bars, fewest to most. */
const SIGNALS = [SignalLowIcon, SignalMediumIcon, SignalHighIcon, SignalIcon]
export function PriorityMark({ value, values, className }: { value: string; values: string[]; className?: string }) {
  const Icon = SIGNALS[levelOf(value, values)]
  return Icon ? <Icon aria-hidden className={cn('size-4 shrink-0 text-muted-foreground', className)} /> : null
}

/** A severity's alert, least to worst: its shape and its color both rise, so it never reads as a priority's bars. */
const ALERTS = [
  { Icon: CircleMinusIcon, tone: 'text-muted-foreground' },
  { Icon: CircleAlertIcon, tone: 'text-muted-foreground' },
  { Icon: TriangleAlertIcon, tone: 'text-warning' },
  { Icon: OctagonAlertIcon, tone: 'text-destructive' }
]
export function SeverityMark({ value, values, className }: { value: string; values: string[]; className?: string }) {
  const alert = ALERTS[levelOf(value, values)]
  return alert ? <alert.Icon aria-hidden className={cn('size-4 shrink-0', alert.tone, className)} /> : null
}

const TONES = {
  todo: 'border-muted-foreground/60',
  doing: 'border-info bg-linear-to-r from-info from-50% to-transparent to-50%',
  done: 'border-success bg-success'
}

/** The small round in front of a state: not started, under way, done. */
export const StateMark = ({ state, className }: { state: Pick<State, 'category'>; className?: string }) => (
  <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full border-2', TONES[toneOf(state.category)], className)} />
)
/** The same for a choice of the filters, which only knows its tone. */
export const ToneMark = ({ tone }: { tone: keyof typeof TONES }) => <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full border-2', TONES[tone])} />

/** How people's names read, picked on the settings page: [style, set]. Their own name until then. */
export const useNameStyle = () => useStored<NameStyle>('names', 'provider')

/** People's own names by identity id ('' for none), as server.ts keeps them (people.ts). */
const own = new Map<string, string>()
const listening = new Set<() => void>()
const queued = new Set<string>()
let waiting: ReturnType<typeof setTimeout> | undefined
let kept: Promise<void> | undefined
const told = (found: Record<string, string>, ids: string[] = Object.keys(found)) => {
  for (const id of ids) own.set(id, found[id] ?? '')
  for (const listen of listening) listen()
}
// Every name kept, once: the lists that come back at launch read right away.
const readKept = () => (kept ??= (server.peopleNames([]) as Promise<Record<string, string>>).then(told, () => undefined))
/** The names of the people on screen, asked together once rendering pauses. */
function ask(id: string) {
  if (own.has(id) || queued.has(id)) return
  queued.add(id)
  waiting ??= setTimeout(() => {
    waiting = undefined
    const ids = [...queued]
    queued.clear()
    void readKept()
      .then(() => ids.filter((i) => !own.has(i)))
      .then(async (left) => {
        if (left.length) told(await (server.peopleNames(left) as Promise<Record<string, string>>), left)
      })
      // Out of reach: Azure DevOps' name stays.
      .catch(() => told({}, ids))
  }, 30)
}

/** A person's name as the settings say (or as `style` says). Their own name shows once Azure DevOps gave it. */
export function usePersonName(style?: NameStyle): (person: Person) => string {
  const [saved] = useNameStyle()
  const theirs = (style ?? saved) !== 'custom'
  const [, update] = useState(0)
  useEffect(() => {
    if (!theirs) return
    const wake = () => update((n) => n + 1)
    listening.add(wake)
    void readKept()
    return () => void listening.delete(wake)
  }, [theirs])
  return (person) => {
    if (!theirs) return person.name
    const name = own.get(person.id)
    if (name === undefined) ask(person.id)
    return name || person.name
  }
}

export function PersonMark({ person, className }: { person: Person | null | undefined; className?: string }) {
  const show = usePersonName()
  if (!person) return <CircleUserIcon aria-label="Unassigned" className={cn('size-5 shrink-0 text-muted-foreground/60', className)} />
  const name = show(person)
  return (
    <Avatar aria-label={name} className={cn('size-5 shrink-0 after:hidden', className)}>
      <AvatarFallback className="text-2xs font-medium tracking-tight text-foreground">{initials(name)}</AvatarFallback>
    </Avatar>
  )
}

/** "10:14" today, "Dec 3, 16:40", "Dec 3, 2025". */
export function when(date: string | number): string {
  const d = new Date(date)
  if (Number.isNaN(d.getTime())) return ''
  return format(d, isToday(d) ? 'HH:mm' : isThisYear(d) ? 'MMM d, HH:mm' : 'MMM d, yyyy')
}

/** Something that went wrong with Azure DevOps, in plain words and with the way out. `stale`: when what still shows was loaded. */
export function Trouble({ error, onRetry, stale, className }: { error: AdoError; onRetry?: () => void; stale?: number; className?: string }) {
  if (error.kind === 'missing')
    return (
      <Empty className={className}>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SearchIcon />
          </EmptyMedia>
          <EmptyTitle>{error.message}</EmptyTitle>
          <EmptyDescription>It does not exist, or you may not see it.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  const never = error.kind === 'auth' && error.message === NOT_CONNECTED
  const detail = never ? undefined : error.kind === 'auth' ? 'Personal access tokens expire: make a new one in Azure DevOps.' : stale ? `Showing what was there at ${when(stale)}.` : undefined
  return (
    <Alert className={className}>
      <TriangleAlertIcon className={error.kind === 'offline' || error.kind === 'busy' ? 'text-warning' : 'text-destructive'} />
      <AlertTitle>{error.message}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        {detail}
        <Said lines={error.said} />
        {error.kind === 'auth' ? (
          // While the app is being built, its header above has Change key.
          !currentProject && (
            <Button size="sm" variant="outline" onClick={() => openAppSettings()}>
              {never ? 'Add token' : 'Change token'}
            </Button>
          )
        ) : (
          onRetry && (
            <Button size="sm" variant="outline" onClick={onRetry}>
              Try again
            </Button>
          )
        )}
      </AlertDescription>
    </Alert>
  )
}

/** Azure DevOps' own words, under ours. */
export const Said = ({ lines, className }: { lines: string[]; className?: string }) =>
  lines.length > 0 && <span className={cn('font-mono wrap-anywhere text-muted-foreground', className)}>Azure DevOps said: {lines.join(' ')}</span>

/** `hint`: quiet text under the label (a sprint's dates). */
export type Option = { value: string; label: string; icon?: ReactNode; hint?: string }

/**
 * A searchable list in a popover. `multi` keeps it open and toggles values. `search` (useListSearch): a long list looked up
 * in Azure DevOps as the user types, so `options` are its answer and are not filtered here.
 */
export function Picker({
  options,
  value,
  multi,
  onChange,
  onOpen,
  search,
  error,
  placeholder,
  align = 'start',
  wide,
  children
}: {
  options: Option[]
  value: string[]
  multi?: boolean
  onChange: (value: string[]) => void
  onOpen?: () => void
  search?: ListSearch
  /** Why the options could not be listed. */
  error?: string
  placeholder: string
  align?: 'start' | 'end'
  /** As wide as its trigger, for one that fills a row. */
  wide?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) onOpen?.()
        if (o) search?.open()
        else search?.setText('')
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className={cn('p-0', wide ? 'w-(--radix-popover-trigger-width)' : 'w-64')} align={align}>
        <Command shouldFilter={!search}>
          <CommandInput placeholder={placeholder} {...(search && { value: search.text, onValueChange: search.setText })} />
          <CommandList>
            <SearchEmpty search={search} error={error} count={options.length} />
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.value}
                  value={`${o.label} ${o.value}`}
                  keywords={o.hint ? [o.hint] : undefined}
                  data-checked={value.includes(o.value)}
                  onSelect={() => {
                    if (multi) return onChange(value.includes(o.value) ? value.filter((v) => v !== o.value) : [...value, o.value])
                    onChange([o.value])
                    setOpen(false)
                  }}
                >
                  {o.icon}
                  {o.hint ? (
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{o.label}</span>
                      <span className="truncate text-muted-foreground">{o.hint}</span>
                    </span>
                  ) : (
                    <span className="truncate">{o.label}</span>
                  )}
                </CommandItem>
              ))}
              {search && <MoreRow search={search} count={options.length} />}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

/** What an empty list says: why it is empty, or that the answer is on its way. */
export function SearchEmpty({ search, error, count }: { search?: ListSearch; error?: string; count: number }) {
  if (search?.waiting && !count)
    return (
      <div className="flex items-center gap-2 p-2 text-sm text-muted-foreground">
        <Spinner className="size-3.5" />
        Searching
      </div>
    )
  if (error && !count) return <p className="p-2 text-sm text-muted-foreground">{error}</p>
  return <CommandEmpty>No results</CommandEmpty>
}

/** The last row of a searched list: Load all while it shows only the first ones, a spinner while an answer comes. */
export function MoreRow({ search, count }: { search: ListSearch; count: number }) {
  if (!count || (search.complete && !search.waiting)) return null
  return (
    <CommandItem value="@all" disabled={search.waiting} className="text-muted-foreground" onSelect={search.loadAll}>
      {search.waiting ? <Spinner className="size-3.5" /> : <ListIcon />}
      {search.waiting ? (search.all ? 'Loading all' : 'Searching') : search.total ? `Show all ${search.total}` : 'Load all'}
    </CommandItem>
  )
}
