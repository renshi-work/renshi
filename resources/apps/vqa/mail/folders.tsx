import type { LucideIcon } from 'lucide-react'
import { useNavigate } from 'react-router'
import { openAccountDialog, useStored } from '@renshi/app'
import { Button, cn, Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, Skeleton } from '@renshi/ui'
import { ChevronDownIcon, ChevronRightIcon, CircleAlertIcon, FolderIcon, PenSquareIcon, PlusIcon } from 'lucide-react'
import { useCompose } from './compose/compose'
import { BOX_ICONS, MailboxMark, Tip } from './parts'
import { useMail } from './shell'
import { BOX_NAMES, BOXES, mailboxLabel, mailboxTitle, placePath, type AccountView, type Box, type Folders, type Place } from './types'

/**
 * Where the mail is. One mailbox: the boxes with their counts (unread; Drafts its drafts), then the user's folders, as
 * v1. Several: All inboxes, Starred and Drafts of every mailbox, then each mailbox (its initial, its name or address,
 * both in its tooltip; folds) with its Inbox, Drafts, Sent, Archive and folders, the rest under More. Add mailbox last
 * in both; folders that cannot be read say why, with Try again (or Sign in again), in their place. A column from
 * 1152 px (`FolderNav`), a select in the list's toolbar below that (`FolderSelect`).
 */

interface Entry {
  key: string
  place: Place
  label: string
  icon: LucideIcon
  count?: number
}

/** A mailbox's boxes shown at once (the rest, and its folders past the first five, under More). */
const SHOWN: Box[] = ['inbox', 'drafts', 'sent', 'archive']
const ALL_SHOWN: Box[] = ['inbox', 'starred', 'drafts']
const FOLDERS_SHOWN = 5

const keyOf = (place: Place) => `${place.account ?? '*'}:${'box' in place ? `box:${place.box}` : `folder:${place.folder}`}`

function boxEntry(box: Box, folders: Folders | undefined, account?: string, label?: string): Entry {
  const place: Place = account === undefined ? { box } : { box, account }
  return { key: keyOf(place), place, label: label ?? BOX_NAMES[box], icon: BOX_ICONS[box], count: folders?.counts[box] }
}

function folderEntries(folders: Folders | undefined, account?: string): Entry[] {
  return (folders?.own ?? []).map((f) => {
    const place: Place = account === undefined ? { folder: f.path } : { folder: f.path, account }
    return { key: keyOf(place), place, label: f.name, icon: FolderIcon, count: f.unread }
  })
}

/** One mailbox's part of the sidebar: what shows at once, and what More holds. */
function mailboxEntries(account: AccountView, folders: Folders | undefined) {
  const own = folderEntries(folders, account.id)
  const shown = [...SHOWN.map((b) => boxEntry(b, folders, account.id)), ...own.slice(0, FOLDERS_SHOWN)]
  const more = [...BOXES.filter((b) => !SHOWN.includes(b)).map((b) => boxEntry(b, folders, account.id)), ...own.slice(FOLDERS_SHOWN)]
  return { shown, more }
}

function useEntries() {
  const m = useMail()
  const current = keyOf(m.place)
  if (!m.several) {
    const folders = m.folders
    return { several: false as const, boxes: BOXES.map((b) => boxEntry(b, folders)), own: folderEntries(folders), current }
  }
  // Every mailbox's counts, added up.
  const summed = (box: Box) => m.accounts.reduce((n, a) => n + (m.mailboxFolders[a.id]?.counts[box] ?? 0), 0)
  const top = ALL_SHOWN.map((b) => ({ ...boxEntry(b, undefined, undefined, b === 'inbox' ? 'All inboxes' : undefined), count: summed(b) }))
  return { several: true as const, top, mailboxes: m.accounts.map((a) => ({ account: a, ...mailboxEntries(a, m.mailboxFolders[a.id]) })), current }
}

/** The column of folders, from 1152 px. */
export function FolderNav() {
  const m = useMail()
  const navigate = useNavigate()
  const compose = useCompose()
  const entries = useEntries()
  const [folded, setFolded] = useStored<string[]>('mail.foldedMailboxes', [])
  const [opened, setOpened] = useStored<string[]>('mail.moreOpen', [])
  const first = !m.folders || m.folders.first
  // The folders could not be read, or the first sync failed: said here, with what helps, never a placeholder for ever.
  const failed = m.foldersError ?? (first && m.problem ? m.problem.text : undefined)
  const retry = () => void m.sync().finally(m.reloadFolders)
  const addMailbox = (
    <Button variant="ghost" size="sm" className="justify-start text-muted-foreground" onClick={() => void openAccountDialog()}>
      <PlusIcon data-icon="inline-start" />
      Add mailbox
    </Button>
  )
  const item = (e: Entry) => {
    const on = e.key === entries.current
    return (
      <button
        key={e.key}
        type="button"
        aria-current={on ? 'page' : undefined}
        className={cn(
          'flex h-7 w-full shrink-0 items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          on && 'bg-accent font-medium'
        )}
        onClick={() => void navigate(placePath(e.place))}
      >
        <e.icon className={cn('size-4 shrink-0', on ? 'text-foreground' : 'text-muted-foreground')} />
        <span className="flex-1 truncate">{e.label}</span>
        {!first && !!e.count && <span className={cn('shrink-0 text-xs tabular-nums', on ? 'font-semibold' : 'text-muted-foreground')}>{e.count}</span>}
      </button>
    )
  }
  return (
    <nav aria-label="Folders" className="flex w-52 shrink-0 flex-col gap-3 overflow-y-auto border-r p-2">
      <Tip label="New message" keys="C" side="right">
        <Button variant="outline" className="w-full" onClick={() => compose.newMessage()}>
          <PenSquareIcon data-icon="inline-start" />
          New message
        </Button>
      </Tip>
      {!entries.several ? (
        <>
          <div className="flex flex-col gap-px">{entries.boxes.map(item)}</div>
          {failed && first ? (
            <div role="alert" className="flex flex-col items-start gap-1.5 px-2 py-1 text-xs">
              <span className="flex items-center gap-1.5 font-medium text-destructive">
                <CircleAlertIcon className="size-3.5 shrink-0" />
                Could not load the folders
              </span>
              <span className="break-words text-muted-foreground">{failed}</span>
              {m.problem?.kind === 'password' ? (
                <Button size="xs" variant="outline" onClick={() => void openAccountDialog({ account: m.accounts[0]?.id })}>
                  Sign in again
                </Button>
              ) : (
                <Button size="xs" variant="outline" onClick={retry}>
                  Try again
                </Button>
              )}
            </div>
          ) : first ? (
            <div className="flex flex-col gap-2 px-2 py-1" aria-hidden>
              <Skeleton className="h-3 w-2/5" />
              <Skeleton className="h-3.5 w-3/4" />
              <Skeleton className="h-3.5 w-3/5" />
            </div>
          ) : (
            entries.own.length > 0 && (
              <div className="flex flex-col gap-px">
                <div className="px-2 py-1 text-xs font-medium text-muted-foreground">Folders</div>
                {entries.own.map(item)}
              </div>
            )
          )}
          <span className="flex-1" />
          {addMailbox}
        </>
      ) : (
        <>
          <div className="flex flex-col gap-px">{entries.top.map(item)}</div>
          {entries.mailboxes.map(({ account, shown, more }) => {
            const isFolded = folded.includes(account.id)
            const moreOpen = opened.includes(account.id) || more.some((e) => e.key === entries.current)
            const trouble = account.state === 'refused' || account.state === 'missing' || account.problem?.kind === 'password'
            return (
              <div key={account.id} className="flex flex-col gap-px">
                <Tip label={mailboxTitle(account) || 'No address'} side="right">
                  <button
                    type="button"
                    aria-expanded={!isFolded}
                    className="flex h-7 w-full items-center gap-2 rounded-md pr-1.5 pl-2 text-left text-xs font-semibold hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    onClick={() => setFolded(isFolded ? folded.filter((id) => id !== account.id) : [...folded, account.id])}
                  >
                    <MailboxMark account={account} size="md" />
                    <span className="flex-1 truncate">{mailboxLabel(account) || 'No address'}</span>
                    {!trouble && account.progress !== undefined && (
                      <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums" aria-label={`Syncing, ${Math.round(account.progress * 100)}%`}>
                        {Math.round(account.progress * 100)}%
                      </span>
                    )}
                    {trouble && <CircleAlertIcon className="size-3.5 shrink-0 text-destructive" aria-label={account.state === 'refused' ? 'Password refused' : 'Not signed in'} />}
                    {isFolded ? <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" /> : <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />}
                  </button>
                </Tip>
                {!isFolded && (
                  <>
                    {shown.map(item)}
                    {moreOpen ? (
                      more.map(item)
                    ) : (
                      <button
                        type="button"
                        className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-muted-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        onClick={() => setOpened([...opened, account.id])}
                      >
                        <ChevronDownIcon className="size-4 shrink-0" />
                        More
                      </button>
                    )}
                  </>
                )}
              </div>
            )
          })}
          <span className="flex-1" />
          {addMailbox}
        </>
      )}
    </nav>
  )
}

/** Below 1152 px: the folders as a select in the list's toolbar, "Inbox 3"; with several mailboxes, a group each. */
export function FolderSelect() {
  const navigate = useNavigate()
  const entries = useEntries()
  const groups: { label?: string; entries: Entry[] }[] = entries.several
    ? [{ entries: entries.top }, ...entries.mailboxes.map((g) => ({ label: mailboxLabel(g.account), entries: [...g.shown, ...g.more] }))]
    : [{ entries: entries.boxes }, ...(entries.own.length ? [{ label: 'Folders', entries: entries.own }] : [])]
  const all = groups.flatMap((g) => g.entries)
  const shown = all.find((e) => e.key === entries.current)
  const option = (e: Entry) => (
    <SelectItem key={e.key} value={e.key}>
      <e.icon className="text-muted-foreground" />
      <span className="flex-1 truncate">{e.label}</span>
      {!!e.count && <span className="ml-auto pl-3 text-xs text-muted-foreground tabular-nums">{e.count}</span>}
    </SelectItem>
  )
  return (
    <Select
      value={entries.current}
      onValueChange={(key) => {
        const e = all.find((x) => x.key === key)
        if (e) void navigate(placePath(e.place))
      }}
    >
      <SelectTrigger size="sm" aria-label="Folder" className="max-w-40 shrink-0 gap-1.5 font-medium">
        <span className="truncate">{shown?.label ?? 'Folder'}</span>
        {!!shown?.count && <span className="font-semibold tabular-nums">{shown.count}</span>}
      </SelectTrigger>
      <SelectContent position="popper" align="start" className="w-62">
        {groups.map((g, i) => (
          <SelectGroup key={g.label ?? i}>
            {i > 0 && <SelectSeparator />}
            {g.label && <SelectLabel>{g.label}</SelectLabel>}
            {g.entries.map(option)}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}
