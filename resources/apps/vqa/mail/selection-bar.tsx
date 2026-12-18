import { useState, type ReactNode } from 'react'
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  Kbd,
  Separator
} from '@renshi/ui'
import { askAgent, attachToChat, useCommands } from '@renshi/app'
import {
  ArchiveIcon,
  CircleAlertIcon,
  FolderInputIcon,
  InboxIcon,
  ListChecksIcon,
  MailIcon,
  MailOpenIcon,
  MoreHorizontalIcon,
  PaperclipIcon,
  SparklesIcon,
  StarIcon,
  TagIcon,
  Trash2Icon,
  XIcon
} from 'lucide-react'
import { andList, countText } from './format'
import { ASK_KEYS, ForGoodDialog, MoveMenu, Tip, useCanLabel } from './parts'
import * as sel from './selection'
import { useMail } from './shell'
import type { Action } from './types'

/**
 * The selection's bar, floating at the bottom over the list and the reader (it is wider than the list): "12 selected",
 * Select all 248 that match, Show only selected, Clear; Archive, Delete, Move, Add to folder, Read, ⋯; and Ask agent, the one filled
 * button. On two lines when narrow. Its actions take every ticked conversation: past the loaded rows, `bulk` on the
 * server, its progress and one Undo in a toast. Its ⌘K group holds the same, with the keys.
 */
export function SelectionBar() {
  const s = useSelectionActions()
  const { m } = s
  const narrow = m.width === 'narrow'
  const [moving, setMoving] = useState(false)
  const [labelling, setLabelling] = useState(false)
  const canLabel = useCanLabel()
  const [forGood, setForGood] = useState(false)
  const remove = () => (s.trash ? setForGood(true) : s.act({ kind: 'delete' }))
  // Past the ticked rows: the server's count when a search asked it, else a list with more than those ticked.
  const canAll = m.selection.mode === 'ids' && (m.matches !== undefined ? m.matches > m.count : !!m.list.page && (m.list.page.more || m.list.page.rows.length > m.count))
  const allWords = m.matches !== undefined ? `Select all ${countText(m.matches)} that match` : 'Select all that match'

  useCommands([
    {
      title: m.count === 1 ? '1 conversation' : `${countText(m.count)} conversations`,
      commands: [
        ...(s.trash
          ? [{ id: 'inbox', label: 'Move to Inbox', icon: 'inbox', run: () => s.act({ kind: 'inbox' }) }]
          : [{ id: 'archive', label: 'Archive', icon: 'archive', keys: 'e', run: () => s.act({ kind: 'archive' }) }]),
        { id: 'delete', label: s.trash ? 'Delete for good' : 'Delete', icon: 'trash-2', keys: '#', run: remove },
        { id: 'move', label: 'Move to…', icon: 'folder-input', keys: 'v', run: () => setMoving(true) },
        ...(canLabel ? [{ id: 'label', label: 'Add to folder…', icon: 'tag', keys: 'l', run: () => setLabelling(true) }] : []),
        { id: 'ask-agent', label: 'Ask agent…', icon: 'sparkles', run: s.ask },
        { id: 'attach', label: 'Attach to chat…', icon: 'paperclip', run: s.attach },
        { id: 'read', label: 'Mark as read', icon: 'mail-open', keys: 'shift+i', run: () => s.act({ kind: 'read', read: true }) },
        { id: 'unread', label: 'Mark as unread', icon: 'mail', keys: 'shift+u', run: () => s.act({ kind: 'read', read: false }) },
        { id: 'star', label: s.starred ? 'Remove star' : 'Star', icon: 'star', keys: 's', run: () => s.act({ kind: 'star', star: !s.starred }) },
        s.spam
          ? { id: 'not-spam', label: 'Not spam', icon: 'inbox', run: () => s.act({ kind: 'notSpam' }) }
          : { id: 'spam', label: 'Report spam', icon: 'circle-alert', keys: '!', run: () => s.act({ kind: 'spam' }) },
        ...(canAll ? [{ id: 'select-all-matching', label: allWords, icon: 'list-checks', run: s.selectAll }] : []),
        { id: 'only-selected', label: m.onlySelected ? 'Show all' : 'Show only selected', icon: 'list-checks', run: () => m.setOnlySelected(!m.onlySelected) },
        { id: 'clear-selection', label: 'Clear selection', icon: 'x', keys: 'esc', run: m.clearSelection }
      ]
    }
  ])

  const count = (
    <span className="pr-1 pl-2 text-sm font-semibold whitespace-nowrap tabular-nums" aria-live="polite">
      {countText(m.count)} selected
    </span>
  )
  const views = (
    <>
      {canAll && (
        <Button size="sm" variant="ghost" onClick={s.selectAll}>
          {narrow ? (m.matches !== undefined ? `All ${countText(m.matches)}` : 'All') : allWords}
        </Button>
      )}
      <Button size="sm" variant={m.onlySelected ? 'secondary' : 'ghost'} aria-pressed={m.onlySelected} onClick={() => m.setOnlySelected(!m.onlySelected)}>
        {narrow ? 'Only selected' : 'Show only selected'}
      </Button>
      <Tip label="Clear selection" keys="Esc">
        <Button size="sm" variant="ghost" aria-label="Clear selection" onClick={m.clearSelection}>
          Clear
          <XIcon data-icon="inline-end" />
        </Button>
      </Tip>
    </>
  )
  const actions = (
    <>
      {s.trash ? (
        <Button size={narrow ? 'default' : 'sm'} variant="outline" onClick={() => s.act({ kind: 'inbox' })}>
          <InboxIcon data-icon="inline-start" />
          Move to Inbox
        </Button>
      ) : (
        <Tip label="Archive" keys="E">
          <Button size={narrow ? 'default' : 'sm'} variant="outline" onClick={() => s.act({ kind: 'archive' })}>
            <ArchiveIcon data-icon="inline-start" />
            Archive
          </Button>
        </Tip>
      )}
      <Tip label={s.trash ? 'Delete for good' : 'Delete'} keys="#">
        <Button size={narrow ? 'icon' : 'icon-sm'} variant="ghost" aria-label={s.trash ? 'Delete for good' : 'Delete'} onClick={remove}>
          <Trash2Icon />
        </Button>
      </Tip>
      <MoveMenu open={moving} onOpenChange={setMoving} onMove={s.act} align="end">
        <Button size={narrow ? 'icon' : 'icon-sm'} variant="ghost" aria-label="Move">
          <FolderInputIcon />
        </Button>
      </MoveMenu>
      {canLabel && (
        <MoveMenu label open={labelling} onOpenChange={setLabelling} onMove={s.act} align="end">
          <Button size={narrow ? 'icon' : 'icon-sm'} variant="ghost" aria-label="Add to folder">
            <TagIcon />
          </Button>
        </MoveMenu>
      )}
      <Tip label="Mark as read" keys="⇧ I">
        <Button size={narrow ? 'icon' : 'icon-sm'} variant="ghost" aria-label="Mark as read" onClick={() => s.act({ kind: 'read', read: true })}>
          <MailOpenIcon />
        </Button>
      </Tip>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size={narrow ? 'icon' : 'icon-sm'} variant="ghost" aria-label="More">
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="top" className="w-58">
          <DropdownMenuItem onSelect={() => s.act({ kind: 'read', read: false })}>
            <MailIcon />
            Mark as unread
            <DropdownMenuShortcut>⇧U</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => s.act({ kind: 'star', star: !s.starred })}>
            <StarIcon />
            {s.starred ? 'Remove star' : 'Star'}
            <DropdownMenuShortcut>S</DropdownMenuShortcut>
          </DropdownMenuItem>
          {s.spam ? (
            <DropdownMenuItem onSelect={() => s.act({ kind: 'notSpam' })}>
              <InboxIcon />
              Not spam
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => s.act({ kind: 'spam' })}>
              <CircleAlertIcon />
              Report spam
              <DropdownMenuShortcut>!</DropdownMenuShortcut>
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={s.attach}>
            <PaperclipIcon />
            Attach to chat…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
  const ask = (
    <Button size={narrow ? 'default' : 'sm'} onClick={s.ask}>
      <SparklesIcon data-icon="inline-start" />
      Ask agent
      {!narrow && <span className="text-xs font-normal opacity-70">{ASK_KEYS}</span>}
    </Button>
  )

  return (
    <div className={cn('pointer-events-none absolute z-10 flex justify-center', narrow ? 'inset-x-3 bottom-3' : 'right-0 bottom-5', !narrow && (m.width === 'wide' ? 'left-52' : 'left-0'))}>
      {narrow ? (
        <div role="toolbar" aria-label="Selection" className="pointer-events-auto flex w-full flex-col gap-1.5 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg">
          <div className="flex items-center gap-0.5">
            {count}
            <span className="flex-1" />
            {views}
          </div>
          <div className="flex items-center gap-0.5">
            {actions}
            <span className="flex-1" />
            {ask}
          </div>
        </div>
      ) : (
        <div role="toolbar" aria-label="Selection" className="pointer-events-auto flex items-center gap-0.5 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg">
          {count}
          {views}
          <Separator orientation="vertical" className="mx-1.5 h-5 self-center" />
          {actions}
          <Separator orientation="vertical" className="mx-1.5 h-5 self-center" />
          {ask}
        </div>
      )}
      <ForGoodDialog open={forGood} onOpenChange={setForGood} what={m.count === 1 ? 'this conversation' : `${countText(m.count)} conversations`} onConfirm={() => s.act({ kind: 'deleteForGood' })} />
    </div>
  )
}

/** What the selection can have done to it, shared by its bar and the pane beside the list. */
function useSelectionActions() {
  const m = useMail()
  const rows = m.rows.filter((r) => m.isSelected(r.thread))
  const trash = 'box' in m.place && m.place.box === 'trash'
  const spam = 'box' in m.place && m.place.box === 'spam'
  const starred = rows.length > 0 && rows.every((r) => r.starred)
  return {
    m,
    rows,
    trash,
    spam,
    starred,
    act: (action: Action) => m.actOnSelection(action),
    ask: () => void askAgent({ item: m.selectionItem() }),
    attach: () => attachToChat(m.selectionItem()),
    // The count is the server's once it answers (`matchCount`, asked in this mode); the loaded rows' until then.
    selectAll: () => m.setSelection(sel.all(m.query, m.matches ?? m.list.page?.rows.length ?? m.count))
  }
}

/** A key and what it does, under the selection's summary. */
function Hint({ keys, children }: { keys?: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      {keys && <Kbd>{keys}</Kbd>}
      {children}
    </span>
  )
}

/**
 * Beside the list, while some are ticked: how many and in which mailboxes, the first five, and the keys. What to do
 * with them is the bar's.
 */
export function SelectionPane() {
  const m = useMail()
  const rows = m.rows.filter((r) => m.isSelected(r.thread))
  const first = rows.slice(0, 5)
  const more = m.count - first.length
  const mailboxes = m.several ? [...new Set(rows.map((r) => m.accountOf(r.account)?.address).filter((a): a is string => !!a))] : []
  return (
    <section aria-label="Selection" className="flex min-w-0 flex-1 flex-col items-center justify-center gap-4 px-6 pt-6 pb-24 text-center">
      <span className="flex size-10 items-center justify-center rounded-lg bg-muted">
        <ListChecksIcon className="size-5" />
      </span>
      <div className="flex flex-col gap-0.5">
        <span className="text-base font-medium">{m.count === 1 ? '1 conversation selected' : `${countText(m.count)} conversations selected`}</span>
        {mailboxes.length > 0 && <span className="text-xs text-muted-foreground">in {andList(mailboxes)}</span>}
      </div>
      {first.length > 0 && (
        <div className="flex w-full max-w-110 flex-col overflow-hidden rounded-lg border text-left text-2sm">
          {first.map((r, i) => (
            <div key={r.thread} className={cn('flex items-baseline gap-2.5 px-3 py-1.5', i > 0 && 'border-t')}>
              <span className="w-38 shrink-0 truncate font-medium">{r.people || 'No one'}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{r.subject.trim() || 'No subject'}</span>
            </div>
          ))}
          {more > 0 && <div className="border-t px-3 py-1.5 text-xs text-muted-foreground">and {countText(more)} more</div>}
        </div>
      )}
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        <Hint keys="⇧">click selects or clears a range</Hint>
        <Hint keys="X">ticks the keyboard’s row</Hint>
        <Hint keys="Esc">clears</Hint>
        {m.count > 1 && <Hint>Drag one, the {countText(m.count)} move together</Hint>}
      </div>
    </section>
  )
}
