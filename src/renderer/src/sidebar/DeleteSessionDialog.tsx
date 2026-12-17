import { worktreeBranch, type SessionMeta } from '../../../shared/core/sessions'
import { isNoProject } from '../../../shared/core/no-project'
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
import { useSettings } from '@/hooks/use-settings'

export function DeleteSessionDialog({
  session,
  onDelete,
  onClose
}: {
  session: SessionMeta | null
  onDelete: (id: string) => void
  onClose: () => void
}) {
  const { deleteBranches } = useSettings()
  return (
    <AlertDialog open={!!session} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{session?.title}”?</AlertDialogTitle>
          <AlertDialogDescription>
            {session?.worktree ? (
              <>
                Removes the session and its separate copy, including uncommitted changes and unsaved edits.{' '}
                {deleteBranches && !session.worktree.existing ? (
                  <>
                    Its branch <code className="font-mono text-xs">{session.worktree.branch}</code> is deleted too (Settings → Git).
                  </>
                ) : (
                  <>
                    Commits stay on <code className="font-mono text-xs">{worktreeBranch(session.worktree)}</code>.
                  </>
                )}
              </>
            ) : session && isNoProject(session.project) ? (
              'Removes the session and everything it saved, including an app you did not install.'
            ) : (
              'Removes the session and everything it saved. Your project folder is not touched.'
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => session && onDelete(session.id)}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
