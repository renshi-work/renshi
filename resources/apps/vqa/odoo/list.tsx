import { useEffect, useState, type ReactNode } from 'react'
import { Button, cn, Item, ItemActions, ItemContent, ItemTitle, Spinner } from '@renshi/ui'
import { useEmbedded } from '@renshi/app'
import { FlagIcon } from 'lucide-react'
import { bucketOf, deadlineLabel, groupTasks, shortcutKey } from './listing'
import { ProjectLabel, sayRefused } from './parts'
import { TaskRow } from './row'
import { useOdoo, useOpenTask } from './shared'
import type { DeadlineGroup, Group, Milestone, Task } from './types'

/** A part of a list: a project, a stage, a deadline. */
export interface Section {
  id: string
  head?: ReactNode
  /** Before its tasks: a deadline's milestones. */
  lead?: ReactNode
  tasks: Task[]
  foot?: ReactNode
}

/** Rows under their headings. ↑ ↓ (j k) move, Enter opens, Shift+F10 or the menu key opens the row's menu. */
export function TaskList({ name, sections, group, narrow }: { name: string; sections: Section[]; group: Group; narrow: boolean }) {
  const { focus, setFocus } = useOdoo()
  const embedded = useEmbedded()
  const ids = sections.flatMap((s) => s.tasks.map((t) => t.id))
  const open = useOpenTask(name, ids)

  useEffect(() => {
    if (embedded) return
    const onKey = (e: KeyboardEvent) => {
      if (!shortcutKey(e)) return
      const at = focus ? ids.indexOf(focus) : -1
      if (e.key === 'ArrowDown' || e.key === 'j') setFocus(ids[Math.min(at + 1, ids.length - 1)])
      else if (e.key === 'ArrowUp' || e.key === 'k') setFocus(ids[Math.max(at - 1, 0)])
      else if (e.key === 'Enter' && at >= 0) open(ids[at])
      else if ((e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) && at >= 0) openMenuOf(ids[at])
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  useScrollToFocus(focus)

  return sections.map((s) => (
    <section key={s.id} className="flex flex-col">
      {s.head && <h2 className="sticky top-0 z-2 flex h-8 shrink-0 items-center gap-2 border-b bg-muted px-3 text-xs font-medium whitespace-nowrap text-muted-foreground">{s.head}</h2>}
      {s.lead}
      {s.tasks.map((t) => (
        <TaskRow key={t.id} task={t} group={group} narrow={narrow} onOpen={() => open(t.id)} />
      ))}
      {s.foot && <div className="flex items-center gap-3 p-3 text-xs text-muted-foreground">{s.foot}</div>}
    </section>
  ))
}

/** The highlighted row's menu, as a right-click on it would open it. */
function openMenuOf(id: number) {
  const row = document.querySelector(`[data-task="${id}"]`)
  const box = row?.getBoundingClientRect()
  if (box) row!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + Math.min(160, box.width / 2), clientY: box.bottom }))
}

/** Back from a task, or with the arrows, its row or card is in view. */
export function useScrollToFocus(focus: number | undefined) {
  useEffect(() => {
    if (focus) document.querySelector(`[data-task="${focus}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [focus])
}

export const HeadFact = ({ children, className }: { children: ReactNode; className?: string }) => <span className={cn('truncate font-normal tabular-nums', className)}>{children}</span>

/** A list in groups (My tasks by project, with each project's customer), or one run of rows. */
export function GroupedList({ name, tasks, group, stageOrder, foot, narrow }: { name: string; tasks: Task[]; group: Group; stageOrder?: string[]; foot?: ReactNode; narrow: boolean }) {
  const { projects } = useOdoo()
  const groups = groupTasks(tasks, group, stageOrder)
  const sections: Section[] = groups.map((g, n) => {
    const customer = group === 'project' ? projects?.find((p) => String(p.id) === g.id)?.customer?.name : undefined
    return {
      id: g.id,
      head: group !== 'none' && (
        <>
          <span className="truncate">{g.label}</span>
          <HeadFact>{g.tasks.length}</HeadFact>
          {customer && <HeadFact className="ml-auto">{customer}</HeadFact>}
        </>
      ),
      tasks: g.tasks,
      foot: n === groups.length - 1 && foot
    }
  })
  return <TaskList name={name} sections={sections} group={group} narrow={narrow} />
}

/** Deadlines: Overdue, Today, This week, Next week, Later; each with the milestones due then, and their progress. */
export function DeadlineList({ name, groups, narrow }: { name: string; groups: DeadlineGroup[]; narrow: boolean }) {
  const sections: Section[] = groups.map((g) => ({
    id: g.bucket,
    head: (
      <>
        <span className={cn(g.bucket === 'overdue' && 'text-destructive')}>{g.label}</span>
        <HeadFact>{g.tasks.length}</HeadFact>
      </>
    ),
    lead: g.milestones.map((m) => <MilestoneRow key={m.id} milestone={m} narrow={narrow} />),
    tasks: g.tasks
  }))
  return <TaskList name={name} sections={sections} group="deadline" narrow={narrow} />
}

/** A milestone among the tasks due when it is: its project, how many of its tasks are done, its deadline. */
function MilestoneRow({ milestone: m, narrow }: { milestone: Milestone; narrow: boolean }) {
  return (
    <Item size="xs" className="min-h-9 cursor-default flex-nowrap rounded-none border-b-border/60 px-3 py-1">
      <FlagIcon aria-label="Milestone" className="size-3.5 shrink-0 text-info" />
      <ItemContent className="min-w-0">
        <ItemTitle className="block w-full min-w-0 truncate font-normal">{m.name}</ItemTitle>
      </ItemContent>
      <ItemActions className="gap-2">
        {!narrow && <ProjectLabel project={m.project} />}
        {m.tasks > 0 && (
          <>
            {!narrow && (
              <span className="flex h-1.5 w-16 gap-px overflow-hidden rounded-full">
                <span className="min-w-0 bg-success" style={{ flexGrow: m.doneTasks }} />
                <span className="min-w-0 bg-muted" style={{ flexGrow: m.tasks - m.doneTasks }} />
              </span>
            )}
            <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
              {m.doneTasks} of {m.tasks}
            </span>
          </>
        )}
        {m.deadline && <span className={cn('w-16 shrink-0 text-right text-xs tabular-nums', bucketOf(m.deadline) === 'overdue' ? 'text-destructive' : 'text-muted-foreground')}>{deadlineLabel(m.deadline)}</span>}
      </ItemActions>
    </Item>
  )
}

/** "Load 50 more". */
export function LoadMore({ load }: { load: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const more = async () => {
    setBusy(true)
    await load().catch((e: unknown) => sayRefused(e))
    setBusy(false)
  }
  return (
    <Button size="sm" variant="outline" disabled={busy} onClick={() => void more()}>
      {busy && <Spinner data-icon="inline-start" />}
      Load 50 more
    </Button>
  )
}
