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
import { mailboxInitial } from './format'
import { useMail } from './shell'
import { BOX_NAMES, mailboxTitle, type AccountView, type Action, type Box, type Place } from './types'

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

/** The place's mailbox's own folders: none in a place of several mailboxes (a folder is one mailbox's). */
function ownFolders(m: ReturnType<typeof useMail>) {
  return m.several && m.place.account === undefined ? [] : (m.folders?.own ?? [])
}

/** The folders a conversation can be added to (`label`, a copy there too): the mailbox's own but the place's. */
function labelDestinations(place: Place, own: { path: string; name: string }[]): Destination[] {
  return own
    .filter((f) => !('folder' in place && place.folder === f.path))
    .map((f) => ({ key: `folder:${f.path}`, label: f.name, icon: FolderIcon, action: { kind: 'label', folder: f.path } as Action }))
}

/** Whether Add to folder has somewhere to add to here. */
export function useCanLabel(): boolean {
  const m = useMail()
  return labelDestinations(m.place, ownFolders(m)).length > 0
}

/**
 * Move to (V): the mailbox's folders, the last one used first, typing narrows them (`MoveTo`). `label`: Add to folder
 * (L), a copy in one of the mailbox's own folders, the conversation staying here. `children` is the button that opens
 * it.
 */
export function MoveMenu({
  open,
  onOpenChange,
  onMove,
  children,
  align = 'start',
  label = false
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onMove: (action: Action) => void
  children: ReactNode
  align?: 'start' | 'end'
  label?: boolean
}) {
  const m = useMail()
  const [last, setLast] = useStored(label ? 'mail.lastLabel' : 'mail.lastMove', '')
  // With several mailboxes, a folder is one mailbox's: All inboxes moves to the boxes every mailbox has.
  const { main, end } = label ? { main: labelDestinations(m.place, ownFolders(m)), end: [] } : destinations(m.place, ownFolders(m))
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
  const words = label ? 'Add to folder' : 'Move to'
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <Tip label={words} keys={label ? 'L' : 'V'}>
        <PopoverTrigger asChild>{children}</PopoverTrigger>
      </Tip>
      <PopoverContent align={align} className="w-66 p-0">
        <Command>
          <CommandInput placeholder={`${words}…`} aria-label={words} />
          <CommandList>
            <CommandEmpty>No such folder</CommandEmpty>
            <CommandGroup>{ordered.map((d) => item(d, d === used ? 'Last used' : undefined))}</CommandGroup>
            {end.length > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup>{end.map((d) => item(d))}</CommandGroup>
              </>
            )}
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

/** A mailbox's colours (`AccountView.color`, 0–7), Renshi's project tones, the first the design's blue. */
const MAILBOX_TONES = [
  'bg-project-5 text-project-5-foreground',
  'bg-project-8 text-project-8-foreground',
  'bg-project-7 text-project-7-foreground',
  'bg-project-1 text-project-1-foreground',
  'bg-project-2 text-project-2-foreground',
  'bg-project-3 text-project-3-foreground',
  'bg-project-4 text-project-4-foreground',
  'bg-project-6 text-project-6-foreground'
]

/** The colours' names, in `MAILBOX_TONES`' order: the Colour swatches' labels on a mailbox's page. */
export const MAILBOX_COLOR_NAMES = ['Blue', 'Green', 'Yellow', 'Purple', 'Teal', 'Orange', 'Lime', 'Pink']

/** A mailbox colour's classes (`AccountView.color`), for its page's swatches. */
export const mailboxTone = (color: number) => MAILBOX_TONES[color % MAILBOX_TONES.length]

const MARK_SIZES = {
  sm: 'size-3.5 rounded-sm text-3xs',
  md: 'size-4 rounded-sm text-2xs',
  lg: 'size-7 rounded-md text-xs',
  xl: 'size-9 rounded-lg text-base'
}

/**
 * A mailbox's coloured initial (its name's, else its domain's): before a row's time, in the sidebar, the conversation's
 * head, Settings. `tip`: its name and address in a tooltip (a row's, where nothing else names it).
 */
export function MailboxMark({
  account,
  size = 'sm',
  className,
  tip = false
}: {
  account: Pick<AccountView, 'address' | 'color' | 'mailboxName'>
  size?: keyof typeof MARK_SIZES
  className?: string
  tip?: boolean
}) {
  const mark = (
    <span
      role="img"
      aria-label={mailboxTitle(account)}
      className={cn('flex shrink-0 items-center justify-center leading-none font-bold', MARK_SIZES[size], MAILBOX_TONES[account.color % MAILBOX_TONES.length], className)}
    >
      {mailboxInitial(account.address, account.mailboxName)}
    </span>
  )
  if (!tip) return mark
  return (
    <Tooltip>
      <TooltipTrigger asChild>{mark}</TooltipTrigger>
      <TooltipContent>{mailboxTitle(account)}</TooltipContent>
    </Tooltip>
  )
}

/** Renshi's Ask agent key, as this computer writes it. */
export const ASK_KEYS = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘J' : 'Ctrl J'
