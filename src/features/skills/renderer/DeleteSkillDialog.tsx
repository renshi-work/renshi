import type { AppSkill } from '../shared'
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

/** Confirms deleting a skill from the library. */
export function DeleteSkillDialog({
  skill,
  onDelete,
  onClose
}: {
  skill: AppSkill | null
  onDelete: (skill: AppSkill) => void
  onClose: () => void
}) {
  return (
    <AlertDialog open={!!skill} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {skill?.name ? <span className="font-mono">{skill.name}</span> : 'this skill'}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its instructions and the values projects filled in for it are removed. Running agents keep it until they next
            start.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => skill && onDelete(skill)}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
