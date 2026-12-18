import type { Project } from '../../../shared/core/projects'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@renshi/design/components/alert-dialog'

export function RemoveProjectDialog({
  project,
  sessions,
  routines,
  onRemove,
  onClose
}: {
  project: Project | null
  /** How many sessions the project has. */
  sessions: number
  routines: number
  onRemove: (path: string) => void
  onClose: () => void
}) {
  return (
    <AlertDialog open={!!project} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>Remove “{project?.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            {sessions === 1
              ? 'Its 1 session is deleted with its separate copy; uncommitted changes and unsaved edits in that copy are lost. '
              : sessions > 1
                ? `Its ${sessions} sessions are deleted with their separate copies; uncommitted changes and unsaved edits in those copies are lost. `
                : ''}
            {routines > 0 && `Its ${routines} ${routines === 1 ? 'routine is' : 'routines are'} deleted too. `}
            The project folder itself is not touched.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => project && onRemove(project.path)}>
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
