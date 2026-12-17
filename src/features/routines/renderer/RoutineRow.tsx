import { ShieldQuestionMarkIcon } from 'lucide-react'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renshi/design/components/context-menu'
import { ProjectAvatar } from '@/components/ProjectAvatar'
import { useProjects } from '@/hooks/use-projects'
import { menuFromKeys } from '@/lib/menu-from-keys'
import { placeName } from '@/lib/sessions'
import { cn } from '@/lib/utils'
import { scheduleWords, type RoutineRun, type RoutineState } from '../shared'
import { RoutineMenuItems } from './RoutineMenuItems'
import { routineStatus, runUnread, statusLabel } from './status'

/**
 * One routine in the list, two lines: where it works and its next time (or what it is at), its name (bold while a run
 * waits for the user or was not read) and its schedule. Its options are under a right-click, Shift+F10 or the Menu key.
 */
export function RoutineRow({
  routine,
  runs,
  unread,
  now,
  selected,
  muted,
  onSelect,
  onDelete
}: {
  routine: RoutineState
  /** The routine's. */
  runs: RoutineRun[]
  /** The sessions not read yet (`unreadSessions`). */
  unread: ReadonlySet<string>
  now: number
  selected: boolean
  /** In the Paused group. */
  muted?: boolean
  onSelect: () => void
  onDelete: () => void
}) {
  const place = placeName(routine.project, useProjects())
  const status = routineStatus(routine, runs)
  const waits = status.kind === 'waiting'
  const fresh = runs.some((r) => runUnread(r, unread))
  const grey = selected ? 'text-muted-foreground-strong' : 'text-muted-foreground'
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <button
          type="button"
          data-routine={routine.id}
          aria-current={selected || undefined}
          className={cn(
            'flex w-full min-w-0 shrink-0 cursor-default flex-col gap-0.75 rounded-lg px-3 py-2.25 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
            selected ? 'bg-accent' : 'hover:bg-muted/50'
          )}
          onClick={onSelect}
          onKeyDown={menuFromKeys}
          onKeyUp={(e) => e.key === 'ContextMenu' && e.preventDefault()}
        >
          <span className={cn('flex h-4 min-w-0 items-center gap-1.5 text-xs', grey)}>
            <ProjectAvatar path={routine.project} />
            <span className="min-w-0 flex-1 truncate">{place}</span>
            <span className={cn('flex shrink-0 items-center gap-1 tabular-nums', waits && 'text-warning-text')}>
              {waits && <ShieldQuestionMarkIcon aria-hidden className="size-3" />}
              {statusLabel(status, now)}
            </span>
          </span>
          <span className="flex min-w-0 items-baseline gap-2">
            <span className={cn('min-w-0 flex-1 truncate text-sm', (waits || fresh) && 'font-semibold', muted && 'text-muted-foreground')}>{routine.name}</span>
            {fresh && <span className="sr-only">Not read yet</span>}
            <span className={cn('max-w-1/2 shrink-0 truncate text-xs', grey)}>{scheduleWords(routine.schedule)}</span>
          </span>
        </button>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-48">
        <RoutineMenuItems routine={routine} runs={runs} menu="context" onDelete={onDelete} />
      </ContextMenuContent>
    </ContextMenu>
  )
}
