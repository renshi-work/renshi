import { useState, type ReactNode } from 'react'
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Avatar,
  AvatarFallback,
  Button,
  cn,
  Command,
  CommandEmpty,
  CommandGroup,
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
  PopoverTrigger
} from '@renshi/ui'
import { currentProject, openAppSettings } from '@renshi/app'
import { format, isThisYear, isToday } from 'date-fns'
import { BookmarkIcon, BugIcon, CircleUserIcon, ClipboardCheckIcon, CrownIcon, DiamondIcon, SearchIcon, SquareCheckIcon, TriangleAlertIcon, TrophyIcon, ZapIcon } from 'lucide-react'
import { NOT_CONNECTED } from './client'
import { AdoError, toneOf, type ItemType, type Person, type State } from './types'

/** The history state of a link to a work item: the list it is opened from, for previous / next. */
export type ItemLinkState = { list: { name: string; ids: number[] } } | null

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
  return <Icon aria-label={type.name} className={cn('size-4 shrink-0 text-muted-foreground', type.kind === 'bug' && 'text-destructive', type.kind === 'issue' && 'text-warning', className)} />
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

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => [...w][0])
    .filter((_, i, all) => i === 0 || i === all.length - 1)
    .join('')
    .toUpperCase()

export function PersonMark({ person, className }: { person: Person | null | undefined; className?: string }) {
  if (!person) return <CircleUserIcon aria-label="Unassigned" className={cn('size-5 shrink-0 text-muted-foreground/60', className)} />
  return (
    <Avatar aria-label={person.name} className={cn('size-5 shrink-0', className)}>
      <AvatarFallback className="text-xs font-medium tracking-tighter text-foreground">{initials(person.name)}</AvatarFallback>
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
  lines.length > 0 && <span className={cn('font-mono text-xs wrap-anywhere text-muted-foreground', className)}>Azure DevOps said: {lines.join(' ')}</span>

export type Option = { value: string; label: string; icon?: ReactNode }

/** A searchable list in a popover. `multi` keeps it open and toggles values. */
export function Picker({
  options,
  value,
  multi,
  onChange,
  onOpen,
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
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className={cn('p-0', wide ? 'w-(--radix-popover-trigger-width)' : 'w-64')} align={align}>
        <Command>
          <CommandInput placeholder={placeholder} />
          <CommandList>
            <CommandEmpty>No results</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.value}
                  value={`${o.label} ${o.value}`}
                  data-checked={value.includes(o.value)}
                  onSelect={() => {
                    if (multi) return onChange(value.includes(o.value) ? value.filter((v) => v !== o.value) : [...value, o.value])
                    onChange([o.value])
                    setOpen(false)
                  }}
                >
                  {o.icon}
                  <span className="truncate">{o.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
