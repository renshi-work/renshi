import { Maximize2Icon, XIcon } from 'lucide-react'
import { useCommands } from '@renshi/app'
import { cn } from '@renshi/ui'
import { useMail } from '../shell'
import { useWriter, type Writing } from './context'
import { IconButton, titleOf, WritingBox } from './writer'

/**
 * Bottom right of Mail: the window open (one at a time) and the minimised ones as bars side by side. The list and the
 * conversation stay usable around them. In a session's pane (narrow) the window takes the pane's width.
 */
export function Dock() {
  const w = useWriter()
  const { width } = useMail()
  const windows = w.items.filter((x) => x.place === 'window')
  const open = windows.find((x) => !x.min)
  const bars = windows.filter((x) => x.min)
  const narrow = width === 'narrow'
  return (
    <>
      {w.active && <WritingCommands key={w.active.draft.id} item={w.active} />}
      {windows.length > 0 && (
        <div className={cn('pointer-events-none absolute inset-0 z-20 flex items-end justify-end gap-2', narrow ? 'px-2 pt-28' : 'px-6 pt-12')}>
          {!(narrow && open) && bars.map((b) => <Bar key={b.draft.id} item={b} grow={narrow} />)}
          {open && <WritingBox key={open.draft.id} item={open} shape="window" narrow={narrow} />}
        </div>
      )}
    </>
  )
}

/** A window minimised: its title opens it again. */
function Bar({ item, grow }: { item: Writing; grow: boolean }) {
  const w = useWriter()
  const id = item.draft.id
  const title = titleOf(item.draft)
  return (
    <div
      className={cn(
        'pointer-events-auto flex h-10 min-w-0 items-center gap-0.5 rounded-t-xl border border-b-0 bg-muted pr-1.5 pl-3.5 shadow-md',
        grow ? 'max-w-70 flex-1' : 'w-70 shrink'
      )}
    >
      <button type="button" className="min-w-0 flex-1 truncate text-left text-sm font-medium outline-none focus-visible:underline" onClick={() => w.minimise(id, false)}>
        {title}
      </button>
      <IconButton label={`Open ${title}`} onClick={() => w.minimise(id, false)}>
        <Maximize2Icon className="size-3.5" />
      </IconButton>
      <IconButton label="Close, keeping the draft" onClick={() => w.close(id)}>
        <XIcon />
      </IconButton>
    </div>
  )
}

/** ⌘K's "This message" while writing: mounted after the page's own, so its group comes first. */
function WritingCommands({ item }: { item: Writing }) {
  const w = useWriter()
  const id = item.draft.id
  useCommands([
    {
      title: 'This message',
      commands: [
        // ⌘↵ sends from the writer itself: a command's key never has ⌘.
        { id: 'send-draft', label: 'Send', icon: 'send', run: () => w.send(id) },
        { id: 'attach-files', label: 'Attach files…', icon: 'paperclip', run: () => w.pick(id) },
        item.place === 'window'
          ? { id: 'minimise-draft', label: 'Minimise', icon: 'minus', run: () => w.minimise(id, true) }
          : { id: 'pop-out-draft', label: 'Pop out', icon: 'square-arrow-out-up-right', run: () => w.popOut(id) },
        { id: 'close-draft', label: 'Close, keeping the draft', icon: 'x', keys: 'esc', run: () => w.close(id) },
        { id: 'discard-draft', label: 'Discard draft', icon: 'trash-2', run: () => w.discard(id) }
      ]
    }
  ])
  return null
}
