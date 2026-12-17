import type { LucideIcon } from 'lucide-react'
import { useNavigate } from 'react-router'
import { Button, cn, Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, Skeleton } from '@renshi/ui'
import { FolderIcon, PenSquareIcon } from 'lucide-react'
import { useCompose } from './compose/compose'
import { BOX_ICONS, Tip } from './parts'
import { useMail } from './shell'
import { BOX_NAMES, BOXES, placePath, type Place } from './types'

/**
 * Where the mail is: the boxes with their counts (unread; Drafts its drafts), then the user's folders. A column from
 * 1152 px (`FolderNav`), a select in the list's toolbar below that (`FolderSelect`).
 */

interface Entry {
  key: string
  place: Place
  label: string
  icon: LucideIcon
  count?: number
}

function useEntries(): { boxes: Entry[]; own: Entry[]; current: string } {
  const m = useMail()
  const counts = m.folders?.counts ?? {}
  const boxes = BOXES.map((box) => ({ key: `box:${box}`, place: { box }, label: BOX_NAMES[box], icon: BOX_ICONS[box], count: counts[box] }))
  const own = (m.folders?.own ?? []).map((f) => ({ key: `folder:${f.path}`, place: { folder: f.path }, label: f.name, icon: FolderIcon, count: f.unread }))
  const current = 'box' in m.place ? `box:${m.place.box}` : `folder:${m.place.folder}`
  return { boxes, own, current }
}

/** The column of folders, from 1152 px. */
export function FolderNav() {
  const m = useMail()
  const navigate = useNavigate()
  const compose = useCompose()
  const { boxes, own, current } = useEntries()
  const first = !m.folders || m.folders.first
  const item = (e: Entry) => {
    const on = e.key === current
    return (
      <button
        key={e.key}
        type="button"
        aria-current={on ? 'page' : undefined}
        className={cn(
          'flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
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
      <div className="flex flex-col gap-px">{boxes.map(item)}</div>
      {first ? (
        <div className="flex flex-col gap-2 px-2 py-1" aria-hidden>
          <Skeleton className="h-3 w-2/5" />
          <Skeleton className="h-3.5 w-3/4" />
          <Skeleton className="h-3.5 w-3/5" />
        </div>
      ) : (
        own.length > 0 && (
          <div className="flex flex-col gap-px">
            <div className="px-2 py-1 text-xs font-medium text-muted-foreground">Folders</div>
            {own.map(item)}
          </div>
        )
      )}
    </nav>
  )
}

/** Below 1152 px: the folders as a select in the list's toolbar, "Inbox 3". */
export function FolderSelect() {
  const navigate = useNavigate()
  const { boxes, own, current } = useEntries()
  const all = [...boxes, ...own]
  const shown = all.find((e) => e.key === current)
  const option = (e: Entry) => (
    <SelectItem key={e.key} value={e.key}>
      <e.icon className="text-muted-foreground" />
      <span className="flex-1 truncate">{e.label}</span>
      {!!e.count && <span className="ml-auto pl-3 text-xs text-muted-foreground tabular-nums">{e.count}</span>}
    </SelectItem>
  )
  return (
    <Select
      value={current}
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
        <SelectGroup>{boxes.map(option)}</SelectGroup>
        {own.length > 0 && (
          <>
            <SelectSeparator />
            <SelectGroup>
              <SelectLabel>Folders</SelectLabel>
              {own.map(option)}
            </SelectGroup>
          </>
        )}
      </SelectContent>
    </Select>
  )
}
