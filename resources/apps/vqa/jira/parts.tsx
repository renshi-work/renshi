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
import { BookmarkIcon, BugIcon, CircleUserIcon, DiamondIcon, LayersIcon, SearchIcon, SquareCheckIcon, TriangleAlertIcon, ZapIcon } from 'lucide-react'
import { NOT_CONNECTED } from './client'
import { JiraError, type Person, type Status, type TicketType } from './types'

/** The history state of a link to a ticket: the list it is opened from, for previous / next. */
export type TicketLinkState = { list: { name: string; keys: string[] } } | null

/** A load that keeps Jira's error whole (useQuery only keeps its message), and when it started. */
export type Loaded<T> = { value: T; at: number; error?: undefined } | { error: JiraError; value?: undefined }
export async function attempt<T>(load: () => Promise<T>): Promise<Loaded<T>> {
  const at = Date.now()
  try {
    return { value: await load(), at }
  } catch (error) {
    return { error: asJiraError(error) }
  }
}

export const asJiraError = (error: unknown) => (error instanceof JiraError ? error : new JiraError('other', error instanceof Error ? error.message : String(error)))

const TYPES = { bug: BugIcon, story: BookmarkIcon, task: SquareCheckIcon, subtask: SquareCheckIcon, epic: LayersIcon, other: DiamondIcon }

export function TypeMark({ type, className }: { type: TicketType; className?: string }) {
  // Companies name their incidents in many ways, and they are neither a bug nor a task to a tester.
  const incident = /incident/i.test(type.name)
  const Icon = incident ? ZapIcon : TYPES[type.kind]
  return <Icon aria-label={type.name} className={cn('size-4 shrink-0 text-muted-foreground', incident ? 'text-warning' : type.kind === 'bug' && 'text-destructive', className)} />
}

const TONES = {
  todo: 'border-muted-foreground/60',
  doing: 'border-info bg-linear-to-r from-info from-50% to-transparent to-50%',
  done: 'border-success bg-success'
}

/** The small round in front of a status: to do, under way, done. */
export const StatusMark = ({ status, className }: { status: Pick<Status, 'tone'>; className?: string }) => (
  <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full border-2', TONES[status.tone], className)} />
)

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

/** Something that went wrong with Jira, in plain words and with the way out. `stale`: when what still shows was loaded. */
export function Trouble({ error, onRetry, stale, className }: { error: JiraError; onRetry?: () => void; stale?: number; className?: string }) {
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
  const detail = never ? undefined : error.kind === 'auth' ? 'Jira tokens last one year at most.' : stale ? `Showing what was there at ${when(stale)}.` : undefined
  return (
    <Alert className={className}>
      <TriangleAlertIcon className={error.kind === 'offline' || error.kind === 'busy' ? 'text-warning' : 'text-destructive'} />
      <AlertTitle>{error.kind === 'auth' && !never ? 'Jira no longer accepts this token' : error.message}</AlertTitle>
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

/** Jira's own words, under ours. */
export const Said = ({ lines, className }: { lines: string[]; className?: string }) =>
  lines.length > 0 && <span className={cn('font-mono text-xs wrap-anywhere text-muted-foreground', className)}>Jira said: {lines.join(' ')}</span>

export type Option = { value: string; label: string; icon?: ReactNode }

/** A searchable list in a popover. `multi` keeps it open and toggles values; `onSearch`: the options are looked up as the user types. */
export function Picker({
  options,
  value,
  multi,
  onChange,
  onSearch,
  placeholder,
  align = 'start',
  children
}: {
  options: Option[]
  value: string[]
  multi?: boolean
  onChange: (value: string[]) => void
  onSearch?: (text: string) => void
  placeholder: string
  align?: 'start' | 'end'
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-64 p-0" align={align}>
        <Command shouldFilter={!onSearch}>
          <CommandInput placeholder={placeholder} onValueChange={onSearch} />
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
