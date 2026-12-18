import type { ReactElement, ReactNode } from 'react'
import {
  Alert,
  AlertDescription,
  AlertTitle,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  cn,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  Kbd,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from '@renshi/ui'
import { openSession, useProjects, useStored } from '@renshi/app'
import { ArchiveIcon, CircleAlertIcon, FileIcon, FolderIcon, InboxIcon, SendIcon, StarIcon, Trash2Icon, type LucideIcon } from 'lucide-react'
import { useMail } from './shell'
import { BOX_NAMES, type Action, type Box, type Place } from './types'

/** Small parts the list and the conversation share. */

export const BOX_ICONS: Record<Box, LucideIcon> = {
  inbox: InboxIcon,
  starred: StarIcon,
  drafts: FileIcon,
  sent: SendIcon,
  archive: ArchiveIcon,
  spam: CircleAlertIcon,
  trash: Trash2Icon
}

/** A button's tooltip: what it does, and its key ("Archive E"). */
export function Tip({ label, keys, children, side }: { label: string; keys?: string; children: ReactElement; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>
        <span className="flex items-center gap-1.5">
          {label}
          {keys && <Kbd>{keys}</Kbd>}
        </span>
      </TooltipContent>
    </Tooltip>
  )
}

export type SessionInfo = ReturnType<ReturnType<typeof useMail>['sessionsOf']>[number]

const DOT: Record<string, string> = {
  running: 'bg-info',
  waiting: 'bg-warning',
  error: 'bg-destructive'
}

/** A linked session's state, as Renshi's sidebar draws it: an idle one green until looked at, then grey. */
export function SessionDot({ session, className }: { session: SessionInfo; className?: string }) {
  const tone = DOT[session.status] ?? (session.unread ? 'bg-success' : 'bg-muted-foreground/40')
  return <span aria-hidden className={cn('size-2 shrink-0 rounded-full', tone, className)} />
}

/** A session the conversation is in, under its subject: its dot, title and project open it. */
export function SessionChip({ session }: { session: SessionInfo }) {
  const projects = useProjects()
  const project = projects.find((p) => p.path === session.project)?.name
  return (
    <button
      type="button"
      className="flex h-6 max-w-full min-w-0 items-center gap-1.5 rounded-md border px-2 text-xs font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      onClick={() => openSession(session.id)}
    >
      <SessionDot session={session} />
      <span className="truncate">{session.title}</span>
      {project && <span className="shrink-0 font-normal text-muted-foreground">{project}</span>}
    </button>
  )
}

interface Destination {
  key: string
  label: string
  icon: LucideIcon
  action: Action
}

/** Where a conversation can go from a place: the boxes that take it, then the user's folders; Spam and Trash apart. */
function destinations(place: Place, own: { path: string; name: string }[]): { main: Destination[]; end: Destination[] } {
  const here = 'box' in place ? `box:${place.box}` : `folder:${place.folder}`
  const box = (b: Box, action: Action): Destination => ({ key: `box:${b}`, label: BOX_NAMES[b], icon: BOX_ICONS[b], action })
  const main = [
    box('inbox', { kind: 'inbox' }),
    box('archive', { kind: 'archive' }),
    ...own.map((f) => ({ key: `folder:${f.path}`, label: f.name, icon: FolderIcon, action: { kind: 'move', folder: f.path } as Action }))
  ].filter((d) => d.key !== here)
  const end = [box('spam', { kind: 'spam' }), box('trash', { kind: 'delete' })].filter((d) => d.key !== here)
  return { main, end }
}

/**
 * Move to (V): the mailbox's folders, the last one used first, typing narrows them (`MoveTo`). `children` is the
 * button that opens it.
 */
export function MoveMenu({ open, onOpenChange, onMove, children, align = 'start' }: { open: boolean; onOpenChange: (open: boolean) => void; onMove: (action: Action) => void; children: ReactNode; align?: 'start' | 'end' }) {
  const m = useMail()
  const [last, setLast] = useStored('mail.lastMove', '')
  const { main, end } = destinations(m.place, m.folders?.own ?? [])
  const used = main.find((d) => d.key === last)
  const ordered = used ? [used, ...main.filter((d) => d !== used)] : main
  const pick = (d: Destination) => {
    setLast(d.key)
    onOpenChange(false)
    onMove(d.action)
  }
  const item = (d: Destination, note?: string) => (
    <CommandItem key={d.key} value={d.label} onSelect={() => pick(d)}>
      <d.icon className="text-muted-foreground" />
      <span className="flex-1 truncate">{d.label}</span>
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
    </CommandItem>
  )
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <Tip label="Move to" keys="V">
        <PopoverTrigger asChild>{children}</PopoverTrigger>
      </Tip>
      <PopoverContent align={align} className="w-66 p-0">
        <Command>
          <CommandInput placeholder="Move to…" aria-label="Move to" />
          <CommandList>
            <CommandEmpty>No such folder</CommandEmpty>
            <CommandGroup>{ordered.map((d) => item(d, d === used ? 'Last used' : undefined))}</CommandGroup>
            <CommandSeparator />
            <CommandGroup>{end.map((d) => item(d))}</CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

/** Delete for good, in Trash: the one action that asks (`DeleteForGood`). `what`: "“Lunch on Friday?”", "3 conversations". */
export function ForGoodDialog({ open, onOpenChange, what, onConfirm }: { open: boolean; onOpenChange: (open: boolean) => void; what: string; onConfirm: () => void }) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">Delete {what} for good?</AlertDialogTitle>
          <AlertDialogDescription>It is removed from the mailbox on the server, for every device. This cannot be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            Delete for good
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** A problem said in its place, its fix under it: "Could not load Inbox", Try again. */
export function ProblemAlert({ title, description, action, destructive = true }: { title: ReactNode; description?: ReactNode; action?: ReactNode; destructive?: boolean }) {
  return (
    <Alert variant={destructive ? 'destructive' : 'default'}>
      <CircleAlertIcon />
      <AlertTitle className="break-words">{title}</AlertTitle>
      {description && <AlertDescription className="break-words">{description}</AlertDescription>}
      {action && <div className="col-start-2 flex gap-2 pt-2">{action}</div>}
    </Alert>
  )
}
