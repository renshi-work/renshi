import { useState, type MouseEvent, type ReactNode } from 'react'
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Avatar,
  AvatarFallback,
  Badge,
  Button,
  cn,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Popover,
  PopoverContent,
  PopoverTrigger,
  StatusDot,
  toast
} from '@renshi/ui'
import { currentProject, openAppSettings, openSession, server, useData, useSessions } from '@renshi/app'
import { format, isThisYear, isToday } from 'date-fns'
import { CheckIcon, CircleUserIcon, MinusIcon, SearchIcon, StarIcon, TriangleAlertIcon } from 'lucide-react'
import { NOT_CONNECTED } from './client'
import { bucketOf, deadlineLabel } from './listing'
import { isClosed, OdooError, STATES, type Ref, type State } from './types'

/**
 * Small parts the lists, the boards, the menus and the task page share. The task page's own parts are in their section
 * at the end.
 */

// ---- loads and errors ----

/** A load that keeps Odoo's error whole (useQuery only keeps its message), and when it started. */
export type Loaded<T> = { value: T; at: number; error?: undefined } | { error: OdooError; value?: undefined }
export async function attempt<T>(load: () => Promise<T>): Promise<Loaded<T>> {
  const at = Date.now()
  try {
    return { value: await load(), at }
  } catch (error) {
    return { error: asOdooError(error) }
  }
}

export const asOdooError = (error: unknown) => (error instanceof OdooError ? error : new OdooError('other', error instanceof Error ? error.message : String(error)))

/** What Odoo refused, said in a toast: one plain sentence, Odoo's own words under it. */
/** Odoo said no to a change: its own reason, or a record the change names is gone (a stage deleted meanwhile). */
export const isRefusal = (e: OdooError) => e.kind === 'refused' || e.kind === 'other' || e.kind === 'missing'

export function sayRefused(error: unknown, sentence?: string) {
  const e = asOdooError(error)
  toast.error(isRefusal(e) ? (sentence ?? e.message) : e.message, { description: e.said.join(' ') || undefined })
}

/**
 * The toast after a change made by a drag or from a menu: Undo for six seconds, so nothing asks "are you sure".
 * `undo` puts things back; what Odoo refuses then is said.
 */
export function undoable(text: string, undo: () => Promise<unknown>) {
  toast.success(text, {
    duration: 6000,
    action: { label: 'Undo', onClick: () => void undo().catch((e: unknown) => sayRefused(e)) }
  })
}

/** "10:14" today, "Dec 3, 16:40", "Dec 3, 2025". */
export function when(date: string | number): string {
  const d = new Date(date)
  if (Number.isNaN(d.getTime())) return ''
  return format(d, isToday(d) ? 'HH:mm' : isThisYear(d) ? 'MMM d, HH:mm' : 'MMM d, yyyy')
}

/**
 * Something that went wrong with Odoo, in plain words and with the way out. `stale`: when what still shows was loaded;
 * `shown`: what that is ("the list", "this task").
 */
export function Trouble({ error, onRetry, stale, shown = 'the list', className }: { error: OdooError; onRetry?: () => void; stale?: number; shown?: string; className?: string }) {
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
  const auth = error.kind === 'auth'
  const never = auth && error.message === NOT_CONNECTED
  const detail = never ? undefined : auth ? 'A key lasts three months at most.' : error.kind === 'noapi' ? 'Odoo Online opens it on the Custom plan only.' : stale ? `Showing ${shown} as of ${when(stale)}.` : undefined
  return (
    <Alert className={className}>
      <TriangleAlertIcon className={error.kind === 'offline' || error.kind === 'busy' ? 'text-warning' : 'text-destructive'} />
      <AlertTitle>{auth && !never ? 'Odoo no longer accepts this key' : error.message}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        {detail}
        <Said lines={error.said} />
        {auth ? (
          // While the app is being built, its header above has Change key.
          !currentProject && (
            <Button size="sm" variant="outline" onClick={() => openAppSettings()}>
              {never ? 'Add key' : 'Change key'}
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

/** Odoo's own words, under ours. */
export const Said = ({ lines, className }: { lines: string[]; className?: string }) =>
  lines.length > 0 && <span className={cn('font-mono text-xs wrap-anywhere text-muted-foreground', className)}>Odoo said: {lines.join(' ')}</span>

// ---- marks ----

const STATE_LOOK: Record<State, string> = {
  in_progress: 'border-muted-foreground/60',
  changes_requested: 'border-warning bg-warning',
  approved: 'border-success',
  waiting: 'border-dashed border-muted-foreground/70',
  done: 'border-success bg-success text-background',
  canceled: 'border-muted-foreground/60 bg-muted-foreground/60 text-background'
}

/** The round in front of every task: its state, the same everywhere. */
export function StateMark({ state, className }: { state: State; className?: string }) {
  return (
    <span role="img" aria-label={STATES[state]} className={cn('inline-flex size-3 shrink-0 items-center justify-center rounded-full border-2', STATE_LOOK[state], className)}>
      {state === 'approved' && <span className="size-1 rounded-full bg-success" />}
      {state === 'done' && <CheckIcon className="size-2" strokeWidth={4} />}
      {state === 'canceled' && <MinusIcon className="size-2" strokeWidth={4} />}
    </span>
  )
}

/**
 * A star when the task is high priority. `levels`: how many this Odoo has (17 and 18: 2, a star; 19: 4, Low, Medium,
 * High, Urgent: a star from High, red for Urgent). Nothing for the others.
 */
export function PriorityMark({ priority, levels = 2, label, className }: { priority: number; levels?: number; label?: string; className?: string }) {
  const high = levels > 2 ? priority >= 2 : priority >= 1
  if (!high) return null
  const urgent = levels > 2 && priority >= 3
  return <StarIcon role="img" aria-label={label ?? (urgent ? 'Urgent' : 'High priority')} className={cn('size-3.5 shrink-0 fill-current', urgent ? 'text-destructive' : 'text-warning', className)} />
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => [...w][0])
    .filter((_, i, all) => i === 0 || i === all.length - 1)
    .join('')
    .toUpperCase()

/** A person's picture: initials; hollow for someone outside the company (a customer). */
export function PersonMark({ person, className }: { person: { name: string; external?: boolean } | null | undefined; className?: string }) {
  if (!person) return <CircleUserIcon aria-label="No one" className={cn('size-5 shrink-0 text-muted-foreground/60', className)} />
  return (
    <Avatar aria-label={person.name} className={cn('size-5 shrink-0', className)}>
      <AvatarFallback className={cn('text-xs font-medium tracking-tighter text-foreground', person.external && 'border bg-transparent')}>{initials(person.name)}</AvatarFallback>
    </Avatar>
  )
}

/** Everyone a task is assigned to, side by side (two initials fill a picture: overlapping hid one); no one, a hollow person. */
export function Assignees({ users, max = 3, className }: { users: { id: number; name: string }[]; max?: number; className?: string }) {
  if (!users.length) return <PersonMark person={null} className={className} />
  const shown = users.slice(0, max)
  const rest = users.length - shown.length
  return (
    <span role="img" aria-label={users.map((u) => u.name).join(', ')} className={cn('flex shrink-0 items-center', className)}>
      {shown.map((u) => (
        <PersonMark key={u.id} person={u} className="ml-0.5 first:ml-0" />
      ))}
      {rest > 0 && <span className="pl-1 text-xs text-muted-foreground tabular-nums">+{rest}</span>}
    </span>
  )
}

/** "Today", "Fri", "Dec 12": a task's deadline; red once it has passed on an open task. */
export function DeadlineLabel({ deadline, state, className }: { deadline?: string; state?: State; className?: string }) {
  if (!deadline) return null
  const late = bucketOf(deadline) === 'overdue' && !(state && isClosed(state))
  return <span className={cn('shrink-0 text-xs whitespace-nowrap tabular-nums', late ? 'text-destructive' : 'text-muted-foreground', className)}>{deadlineLabel(deadline)}</span>
}

/** A task's project, quietly, where several projects show together. */
export function ProjectLabel({ project, className }: { project: Ref | null; className?: string }) {
  if (!project) return null
  return (
    <Badge variant="outline" className={cn('max-w-44 shrink font-normal text-muted-foreground', className)}>
      <span className="truncate">{project.name}</span>
    </Badge>
  )
}

// ---- sessions on tasks ----

export type Session = ReturnType<typeof useSessions>[number]

/** The sessions linked to each task (by its id), the latest link first; one deleted in Renshi is gone from here too. */
export function useTaskSessions(): Map<number, Session[]> {
  const links = useData(() => server.sessionLinks() as Promise<{ taskId: number; sessionId: string }[]>)
  const sessions = new Map(useSessions().map((s) => [s.id, s]))
  const byTask = new Map<number, Session[]>()
  for (const { taskId, sessionId } of links.data ?? []) {
    const session = sessions.get(sessionId)
    if (session) byTask.set(taskId, [...(byTask.get(taskId) ?? []), session])
  }
  return byTask
}

/** As in Renshi's sidebar: green when it finished and was not looked at yet, else grey. */
export const SessionDot = ({ session }: { session: Session }) => <StatusDot status={session.status === 'idle' && !session.unread ? 'off' : session.status} />

/** On a row or a card: the session working on the task, or how many do. `small`: only its dot. */
export function SessionsMark({ linked, small }: { linked: Session[] | undefined; small?: boolean }) {
  if (!linked?.length) return null
  const stop = (e: MouseEvent) => e.stopPropagation()
  const first = linked.find((s) => s.status === 'waiting') ?? linked.find((s) => s.status === 'running') ?? linked[0]
  const button = (
    <Button
      size={small ? 'icon-xs' : 'xs'}
      variant="ghost"
      className="font-normal text-muted-foreground"
      aria-label={small ? (linked.length > 1 ? `${linked.length} sessions` : linked[0].title) : undefined}
      onClick={(e) => {
        stop(e)
        if (linked.length === 1) openSession(first.id)
      }}
    >
      <SessionDot session={first} />
      {!small && <span className="max-w-40 truncate">{linked.length > 1 ? `${linked.length} sessions` : first.title}</span>}
    </Button>
  )
  if (linked.length === 1) return button
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64" onClick={stop}>
        {linked.map((s) => (
          <DropdownMenuItem key={s.id} onSelect={() => openSession(s.id)}>
            <SessionDot session={s} />
            <span className="truncate">{s.title}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// ---- a searchable pick ----

export type Option = { value: string; label: string; icon?: ReactNode }

/** A searchable list in a popover. `multi` keeps it open and toggles values. */
export function Picker({
  options,
  value,
  multi,
  onChange,
  placeholder,
  align = 'start',
  children
}: {
  options: Option[]
  value: string[]
  multi?: boolean
  onChange: (value: string[]) => void
  placeholder: string
  align?: 'start' | 'end'
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-64 p-0" align={align}>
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
