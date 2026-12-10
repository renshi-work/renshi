import type { AgentProfile } from '../../../shared/core/profiles'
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

/** Confirms deleting one of the user's profiles. */
export function DeleteProfileDialog({
  profile,
  onDelete,
  onClose
}: {
  profile: AgentProfile | null
  onDelete: (profile: AgentProfile) => void
  onClose: () => void
}) {
  return (
    <AlertDialog open={!!profile} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {profile?.name ? `“${profile.name}”` : 'this profile'}?</AlertDialogTitle>
          <AlertDialogDescription>
            Chats that already started keep running with it. New chats can no longer pick it.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => profile && onDelete(profile)}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
