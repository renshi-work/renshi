import { CopyIcon, PauseIcon, PencilIcon, PlayIcon, RotateCcwIcon, Trash2Icon } from 'lucide-react'
import { ContextMenuGroup, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut } from '@renshi/design/components/context-menu'
import { DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut } from '@renshi/design/components/dropdown-menu'
import { shortcutLabel } from '@/lib/shortcuts'
import { runActive, type RoutineRun, type RoutineState } from '../shared'
import { duplicateRoutine, pauseRoutine, runRoutine } from './actions'
import { renameRoutine } from './place'
import { isOver } from './status'

const PARTS = {
  context: { Group: ContextMenuGroup, Item: ContextMenuItem, Separator: ContextMenuSeparator, Shortcut: ContextMenuShortcut },
  dropdown: { Group: DropdownMenuGroup, Item: DropdownMenuItem, Separator: DropdownMenuSeparator, Shortcut: DropdownMenuShortcut }
}

/** A routine's options, the same under a right-click on its row and under its page's … button. */
export function RoutineMenuItems({
  routine,
  runs,
  menu,
  onDelete
}: {
  routine: RoutineState
  /** The routine's. */
  runs: RoutineRun[]
  menu: keyof typeof PARTS
  /** Asks first. */
  onDelete: () => void
}) {
  const { Group, Item, Separator, Shortcut } = PARTS[menu]
  return (
    <>
      <Group>
        <Item disabled={runs.some(runActive)} onSelect={() => runRoutine(routine.id)}>
          <PlayIcon />
          Run now
        </Item>
        {!isOver(routine) && (
          <Item onSelect={() => pauseRoutine(routine)}>
            {routine.paused ? <RotateCcwIcon /> : <PauseIcon />}
            {routine.paused ? 'Resume' : 'Pause'}
          </Item>
        )}
      </Group>
      <Separator />
      <Group>
        <Item onSelect={() => renameRoutine(routine.id)}>
          <PencilIcon />
          Rename
          <Shortcut>F2</Shortcut>
        </Item>
        <Item onSelect={() => duplicateRoutine(routine.id)}>
          <CopyIcon />
          Duplicate
        </Item>
      </Group>
      <Separator />
      <Group>
        <Item variant="destructive" onSelect={onDelete}>
          <Trash2Icon />
          Delete
          <Shortcut>{shortcutLabel('mod+backspace')}</Shortcut>
        </Item>
      </Group>
    </>
  )
}
