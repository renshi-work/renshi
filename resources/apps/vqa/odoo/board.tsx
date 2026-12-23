import { useState, type DragEvent } from 'react'
import { Button, cn, ToggleGroup, ToggleGroupItem } from '@renshi/ui'
import { draggable, useQuery, useStored } from '@renshi/app'
import { odoo } from './data'
import { taskItem } from './items'
import { stageFor } from './listing'
import { useScrollToFocus } from './list'
import { TaskContextMenu } from './menu'
import { Assignees, DeadlineLabel, PriorityMark, ProjectLabel, sayRefused, SessionsMark, StateMark, undoable } from './parts'
import { useOdoo, useOpenTask } from './shared'
import type { Column, Ref, Stage, Task } from './types'

/**
 * The tasks in columns: the projects' stages (those of the same name are one column), or the user's own stages (My
 * tasks, `personal`). One scroll for the whole board, the column names on top; one column at a time when narrow.
 * A card dropped on a column moves there at once, with Undo; a card of one project only drops on its project's stages,
 * the others dimmed while it is dragged.
 */
export function Board({ view, name, tasks, columns, personal, narrow }: { view: string; name: string; tasks: Task[]; columns: Column[]; personal: boolean; narrow: boolean }) {
  const { focus, patch } = useOdoo()
  // Folded or opened by hand; untouched, a column Odoo folds (Done, usually) or an empty one is folded.
  const [folds, setFolds] = useStored<Record<string, boolean>>('folds', {})
  const [picked, setPicked] = useState<string>()
  const [lifted, setLifted] = useState<Task | null>(null)
  const [over, setOver] = useState<string>()
  useScrollToFocus(focus)

  // Which stage of a column a card of a project goes to.
  const projectIds = [...new Set(columns.flatMap((c) => c.projectIds))].sort((a, b) => a - b)
  const stages = useQuery(() => (personal || !projectIds.length ? Promise.resolve([] as Stage[]) : odoo.stages(projectIds)), [personal, projectIds.join()], { key: 'board-stages', fresh: 5 * 60_000 })
  const several = personal || projectIds.length > 1

  const columnOf = (t: Task) => (personal ? (t.personalStage?.id ?? columns[0]?.stageIds[0]) : t.stage?.id)
  const all = columns.map((column) => ({ ...column, tasks: tasks.filter((t) => column.stageIds.includes(columnOf(t)!)) }))
  const open = useOpenTask(
    name,
    all.flatMap((c) => c.tasks.map((t) => t.id))
  )

  /** The stage a dragged card goes to in `column`; none = it may not go there. */
  const targetOf = (task: Task, column: Column): Ref | undefined => {
    if (personal) return { id: column.stageIds[0], name: column.name }
    const project = task.project?.id
    if (!stages.data)
      // Until Odoo says which stage is whose: a column of one stage, of the card's project.
      return project !== undefined && column.projectIds.includes(project) && column.stageIds.length === 1 ? { id: column.stageIds[0], name: column.name } : undefined
    const stage = stageFor(column, project, stages.data)
    return stage && { id: stage.id, name: stage.name }
  }

  const drop = (task: Task, column: Column) => {
    setLifted(null)
    const to = targetOf(task, column)
    if (!to) return
    const key = `#${task.id}`
    const as = (stage: Ref | null): Partial<Task> => (personal ? { personalStage: stage } : { stage })
    const was = personal ? task.personalStage : task.stage
    const set = (stage: Ref) => (personal ? odoo.setPersonalStage(task.id, stage.id) : odoo.setStage(task.id, stage.id))
    patch(task.id, as(to))
    set(to).then(
      () =>
        undoable(`${key} moved to ${to.name}`, async () => {
          patch(task.id, as(was))
          try {
            if (was) await set(was)
          } catch (error) {
            patch(task.id, as(to))
            throw error
          }
        }),
      (error: unknown) => {
        patch(task.id, as(was))
        sayRefused(error, `Odoo refused to move ${key} to ${to.name}.`)
      }
    )
  }

  const card = (task: Task) => (
    <TaskCard
      key={task.id}
      task={task}
      several={several && !personal}
      lifted={lifted?.id === task.id}
      onOpen={() => open(task.id)}
      onLift={() => setTimeout(() => setLifted(task))}
      onDrop={() => {
        setLifted(null)
        setOver(undefined)
      }}
    />
  )

  if (narrow) {
    const shown = all.find((c) => c.name === picked) ?? all.find((c) => c.tasks.some((t) => t.id === focus)) ?? all.find((c) => c.tasks.length) ?? all[0]
    return (
      <>
        <ToggleGroup type="single" size="sm" variant="outline" value={shown?.name} onValueChange={(v) => v && setPicked(v)} className="scrollbar-none w-full shrink-0 overflow-x-auto border-b px-3 py-2">
          {all.map((c) => (
            <ToggleGroupItem key={c.name} value={c.name} className="font-normal">
              {c.name}
              <span className="text-muted-foreground tabular-nums">{c.tasks.length}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 py-2.5">
          {shown?.tasks.map(card)}
          {!shown?.tasks.length && <span className="py-4 text-sm text-muted-foreground">No task here</span>}
        </div>
      </>
    )
  }

  return (
    // One scroll for the whole board, both ways; each column as tall as its cards, its name staying on top.
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="flex min-h-full w-max min-w-full gap-2 px-3 py-2.5">
        {all.map((column) => {
          const id = `${view}:${column.name}`
          const folded = folds[id] ?? (column.folded || !column.tasks.length)
          const own = !!lifted && column.stageIds.includes(columnOf(lifted)!)
          const closed = !!lifted && !own && !targetOf(lifted, column)
          const target = !!lifted && !own && !closed
          const dropProps = {
            onDragOver: (e: DragEvent) => {
              if (!target) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              if (over !== column.name) setOver(column.name)
            },
            onDragLeave: (e: DragEvent) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(undefined),
            onDrop: (e: DragEvent) => {
              if (!target || !lifted) return
              e.preventDefault()
              setOver(undefined)
              drop(lifted, column)
            }
          }
          const look = cn('rounded-lg bg-muted/50 transition-opacity', closed && 'opacity-40', target && over === column.name && 'ring-2 ring-ring ring-inset')
          const fold = () => setFolds({ ...folds, [id]: !folded })
          if (folded)
            return (
              <button
                key={column.name}
                aria-label={`Show ${column.name}`}
                className={cn(look, 'flex w-9 shrink-0 flex-col items-center gap-2.5 py-2.5 text-xs text-muted-foreground hover:text-foreground')}
                onClick={fold}
                {...dropProps}
              >
                <span className="tabular-nums">{column.tasks.length}</span>
                <span className="whitespace-nowrap [writing-mode:vertical-rl]">{column.name}</span>
              </button>
            )
          return (
            <section key={column.name} className={cn(look, 'flex w-72 shrink-0 flex-col')} {...dropProps}>
              {/* Opaque while cards pass under it: the page's colour, then the column's. */}
              <div className="sticky top-0 z-1 rounded-t-lg bg-background">
                <div className="rounded-t-lg bg-muted/50">
                  <Button size="sm" variant="ghost" aria-label={`Fold ${column.name}`} className="h-8 w-full justify-start gap-2" onClick={fold}>
                    <span className="truncate">{column.name}</span>
                    <span className="font-normal text-muted-foreground tabular-nums">{column.tasks.length}</span>
                  </Button>
                </div>
              </div>
              <div className="flex flex-col gap-1.5 px-1.5 pb-1.5">{column.tasks.map(card)}</div>
            </section>
          )
        })}
      </div>
    </div>
  )
}

/** A card: state, number, a star when it is high priority, assignees; the title; its project (several on screen) and deadline. */
function TaskCard({ task, several, lifted, onOpen, onLift, onDrop }: { task: Task; several: boolean; lifted: boolean; onOpen: () => void; onLift: () => void; onDrop: () => void }) {
  const { sessions, focus, priorities } = useOdoo()
  // A card goes to a column, or to a chat as any task does.
  const toChat = draggable(taskItem(task))
  const linked = sessions.get(task.id)
  return (
    <TaskContextMenu task={task}>
      <div
        {...toChat}
        role="button"
        tabIndex={0}
        data-task={task.id}
        aria-current={focus === task.id || undefined}
        draggable
        onDragStart={(e) => {
          toChat.onDragStart(e)
          e.dataTransfer.effectAllowed = 'copyMove'
          onLift()
        }}
        onDragEnd={() => {
          toChat.onDragEnd()
          onDrop()
        }}
        onClick={onOpen}
        onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && onOpen()}
        className={cn(
          'flex shrink-0 cursor-default flex-col gap-1.5 rounded-lg border bg-card p-2 text-sm outline-none hover:border-input focus-visible:ring-2 focus-visible:ring-ring aria-current:border-ring',
          lifted && 'opacity-45'
        )}
      >
        <div className="flex items-center gap-1.5">
          <StateMark state={task.state} />
          <span className="font-mono text-xs text-muted-foreground">#{task.id}</span>
          <PriorityMark priority={task.priority} levels={priorities?.length} />
          <span className="flex-1" />
          <Assignees users={task.assignees} />
        </div>
        <span className="line-clamp-3 leading-snug">{task.title}</span>
        {(several || !!task.deadline || !!linked?.length) && (
          <div className="flex min-w-0 items-center gap-1.5">
            {several && <ProjectLabel project={task.project} className="max-w-36" />}
            <span className="flex-1" />
            <SessionsMark linked={linked} small />
            <DeadlineLabel deadline={task.deadline} state={task.state} />
          </div>
        )}
      </div>
    </TaskContextMenu>
  )
}
