import type { ReactNode } from 'react'
import { Item, ItemActions, ItemContent, ItemTitle, cn } from '@renshi/ui'
import { draggable } from '@renshi/app'
import { taskItem } from './items'
import { TaskContextMenu } from './menu'
import { Assignees, DeadlineLabel, PriorityMark, ProjectLabel, SessionsMark, StateMark } from './parts'
import { useOdoo } from './shared'
import type { Group, Task } from './types'

/**
 * A task in a list: its state, number, a star when it is high priority, the title, its sessions, then the project and
 * the stage unless the list is grouped by them, the deadline and the assignees. No buttons: its menu is a right-click.
 */
export function TaskRow({ task, group, narrow, onOpen }: { task: Task; group: Group; narrow: boolean; onOpen: () => void }) {
  const { sessions, focus, priorities } = useOdoo()
  const focused = focus === task.id
  // Dragged onto a chat's message box, the task becomes an attachment there.
  const toChat = draggable(taskItem(task))
  return (
    <TaskContextMenu task={task}>
      <Item
        size="xs"
        variant={focused ? 'muted' : 'default'}
        data-task={task.id}
        aria-current={focused || undefined}
        {...toChat}
        className="min-h-9 cursor-default flex-nowrap rounded-none border-b-border/60 px-3 py-1 hover:bg-muted/50"
        onClick={onOpen}
      >
        <StateMark state={task.state} />
        <span className="w-14 shrink-0 truncate font-mono text-xs text-muted-foreground">#{task.id}</span>
        {/* An xs item takes its gap away: the star keeps its own. */}
        <ItemContent className="min-w-0 flex-row items-center group-data-[size=xs]/item:gap-1.5">
          <PriorityMark priority={task.priority} levels={priorities?.length} />
          <ItemTitle className="block w-full min-w-0 truncate font-normal">{task.title}</ItemTitle>
        </ItemContent>
        <ItemActions className="gap-2">
          <SessionsMark linked={sessions.get(task.id)} small={narrow} />
          {!narrow && group !== 'project' && <ProjectLabel project={task.project} />}
          {!narrow && group !== 'stage' && task.stage && <span className="max-w-32 truncate text-xs text-muted-foreground">{task.stage.name}</span>}
          <RowFact className={cn(narrow ? 'w-auto' : 'w-16')}>
            <DeadlineLabel deadline={task.deadline} state={task.state} />
          </RowFact>
          <Assignees users={task.assignees} />
        </ItemActions>
      </Item>
    </TaskContextMenu>
  )
}

const RowFact = ({ className, children }: { className: string; children: ReactNode }) => <span className={cn('flex shrink-0 justify-end', className)}>{children}</span>
