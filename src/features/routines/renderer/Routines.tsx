import { useEffect, useMemo, useRef, useState } from 'react'
import { PlusIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { SidebarToggle } from '@/components/SidebarToggle'
import { TitleBarSpacer } from '@/components/TitleBarSpacer'
import { useElementBelow } from '@/hooks/use-element-width'
import { useNow } from '@/hooks/use-now'
import { cn } from '@/lib/utils'
import type { SettingsPageId } from '@/settings/page-ids'
import { useSessionList } from '@/store/sessions/hooks'
import type { RoutineRun, RoutineState } from '../shared'
import { deleteRoutine } from './actions'
import { DeleteRoutineDialog } from './DeleteRoutineDialog'
import { useNewRoutine } from './new-routine'
import { renameRoutine, selectRoutine, useRoutinesPlace } from './place'
import { RoutinePage } from './RoutinePage'
import { RoutineRow } from './RoutineRow'
import { RoutinesFirstUse } from './RoutinesFirstUse'
import { routineGroups, runsByRoutine, unreadSessions } from './status'
import { useRoutines, useRoutinesLoaded } from './use-routines'

/** Narrower, the list or the open routine fills the screen. */
const ONE_PANE_BELOW = 800
/** Where the screen's keys belong to what has the focus. */
const TAKES_KEYS = 'input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=menu], [role=dialog], [role=alertdialog], [role=listbox], [role=combobox]'
const NO_RUNS: RoutineRun[] = []

/**
 * The messages Renshi sends by itself: the list on the left by next time, the paused and the done ones under it, the open one on the
 * right (`RoutinePage`). Up and Down go through the list, F2 renames, the delete shortcut asks to delete.
 */
export function Routines({ onSettings }: { onSettings: (page: SettingsPageId, target?: string) => void }) {
  const { routines, runs } = useRoutines()
  const loaded = useRoutinesLoaded()
  const sessions = useSessionList()
  const place = useRoutinesPlace()
  const now = useNow()
  const newRoutine = useNewRoutine()
  const root = useRef<HTMLDivElement>(null)
  const narrow = useElementBelow(root, ONE_PANE_BELOW)
  const [asked, setAsked] = useState<{ routine: RoutineState; sessions: number } | null>(null)

  const runsOf = useMemo(() => runsByRoutine(runs), [runs])
  const groups = useMemo(() => routineGroups(routines, runsOf), [routines, runsOf])
  const unread = useMemo(() => unreadSessions(sessions), [sessions])
  const there = useMemo(() => new Set(sessions.map((s) => s.id)), [sessions])
  const rows = [...groups.planned, ...groups.paused, ...groups.done]
  const chosen = rows.find((r) => r.id === place.selected)
  const open = chosen ?? (narrow ? undefined : rows[0])

  // Beside the list one is always open, and stays so: the list's order changes with its times and while it is edited.
  const beside = narrow ? undefined : open?.id
  useEffect(() => {
    if (beside && beside !== place.selected) selectRoutine(beside)
  }, [beside, place.selected])

  const ask = (routine: RoutineState) => {
    const started = new Set((runsOf.get(routine.id) ?? NO_RUNS).flatMap((run) => (run.sessionId && there.has(run.sessionId) ? [run.sessionId] : [])))
    setAsked({ routine, sessions: started.size })
  }
  const remove = (routine: RoutineState) => {
    // The row that takes its place opens.
    if (routine.id === open?.id) {
      const at = rows.findIndex((r) => r.id === routine.id)
      selectRoutine(narrow ? null : ((rows[at + 1] ?? rows[at - 1])?.id ?? null))
    }
    deleteRoutine(routine.id)
  }

  const onKey = (e: KeyboardEvent) => {
    const from = e.target instanceof HTMLElement ? e.target : null
    if (e.defaultPrevented || !open || from?.closest(TAKES_KEYS) || document.querySelector('[role=dialog], [role=alertdialog], [role=menu], [role=listbox]')) return
    const plain = !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey
    if (plain && e.key === 'F2') {
      e.preventDefault()
      renameRoutine(open.id)
    } else if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === 'Backspace' || e.key === 'Delete')) {
      e.preventDefault()
      ask(open)
    } else if (plain && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      // In the page they scroll.
      if (from?.closest('[data-routine-page]')) return
      e.preventDefault()
      const next = rows[rows.indexOf(open) + (e.key === 'ArrowDown' ? 1 : -1)]
      if (next) {
        selectRoutine(next.id)
        focusRow(root.current, next.id)
      }
    }
  }
  // The latest render's, for one listener.
  const keys = useRef(onKey)
  useEffect(() => {
    keys.current = onKey
  })
  useEffect(() => {
    const listen = (e: KeyboardEvent) => keys.current(e)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  // The arrows work at once; a name being changed keeps its field.
  const first = open?.id
  const focused = useRef(false)
  useEffect(() => {
    if (focused.current || !first || place.renaming) return
    focused.current = true
    focusRow(root.current, first)
  }, [first, place.renaming])

  const newButton = (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="ml-auto app-no-drag" aria-label="New routine" onClick={newRoutine}>
          <PlusIcon />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">New routine</TooltipContent>
    </Tooltip>
  )
  const row = (routine: RoutineState, muted?: boolean) => (
    <RoutineRow
      key={routine.id}
      routine={routine}
      runs={runsOf.get(routine.id) ?? NO_RUNS}
      unread={unread}
      now={now}
      selected={routine.id === open?.id}
      muted={muted}
      onSelect={() => selectRoutine(routine.id)}
      onDelete={() => ask(routine)}
    />
  )
  const resting = [
    { title: 'Paused', list: groups.paused },
    { title: 'Done', list: groups.done }
  ]
  const full = loaded && !rows.length
  const header = (
    <header className="flex h-11 shrink-0 items-center gap-0.5 border-b pr-2 app-drag">
      <SidebarToggle />
      <h1 className="pl-4 text-sm font-semibold">Routines</h1>
      {newButton}
      {(narrow || !open) && <TitleBarSpacer />}
    </header>
  )

  return (
    <div ref={root} className="flex min-w-0 flex-1">
      {full ? (
        <div className="flex min-w-0 flex-1 flex-col">
          {header}
          <RoutinesFirstUse />
        </div>
      ) : (
        <>
          {!(narrow && open) && (
            <div className={cn('flex shrink-0 flex-col', narrow ? 'min-w-0 flex-1' : 'w-95 border-r')}>
              {header}
              <nav aria-label="Routines" className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto p-2">
                {groups.planned.map((routine) => row(routine))}
                {resting.map(
                  ({ title, list }) =>
                    list.length > 0 && (
                      <section key={title} aria-label={title} className="flex flex-col gap-px">
                        <h2 className="px-3 pt-4 pb-1 text-xs font-medium text-muted-foreground">{title}</h2>
                        {list.map((routine) => row(routine, true))}
                      </section>
                    )
                )}
              </nav>
            </div>
          )}
          {open && (
            <div data-routine-page className="flex min-w-0 flex-1">
              <RoutinePage
                key={open.id}
                routine={open}
                runs={runsOf.get(open.id) ?? NO_RUNS}
                unread={unread}
                sessions={there}
                renaming={place.renaming && place.selected === open.id}
                onBack={narrow ? () => selectRoutine(null) : undefined}
                onDelete={() => ask(open)}
                onSettings={onSettings}
              />
            </div>
          )}
        </>
      )}
      <DeleteRoutineDialog asked={asked} onDelete={remove} onClose={() => setAsked(null)} />
    </div>
  )
}

const focusRow = (root: HTMLElement | null, id: string) => root?.querySelector<HTMLElement>(`[data-routine="${CSS.escape(id)}"]`)?.focus()
