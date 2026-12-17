import type { AppSkill } from '../shared'
import { skillOwner } from './SkillTag'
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

/** Confirms deleting one of the user's skills; of a copy, the one it replaced is used again. */
export function DeleteSkillDialog({
  skill,
  replaces,
  onDelete,
  onClose
}: {
  skill: AppSkill | null
  replaces?: AppSkill
  onDelete: () => void
  onClose: () => void
}) {
  return (
    <AlertDialog open={!!skill} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>{replaces ? 'Delete your copy?' : `Delete ${skill?.name || 'this skill'}?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {replaces ? `${skillOwner(replaces)}'s own ${replaces.name} is used again.` : 'Its instructions go, with the values projects filled in for it.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onDelete}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
