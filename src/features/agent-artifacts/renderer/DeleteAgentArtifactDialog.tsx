import type { AgentArtifact } from '../shared'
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

/** Confirms deleting an agent artifact: the file or folder, its saved versions and its comments. */
export function DeleteAgentArtifactDialog({
  artifact,
  comments,
  onDelete,
  onClose
}: {
  artifact: AgentArtifact | null
  /** How many comments go with it. */
  comments: number
  onDelete: (artifact: AgentArtifact) => void
  onClose: () => void
}) {
  return (
    <AlertDialog open={!!artifact} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{artifact?.title}”?</AlertDialogTitle>
          <AlertDialogDescription>
            The {artifact?.type === 'folder' ? 'folder and its files are' : 'file is'} removed from the session&apos;s artifacts
            folder, with {artifact?.versions ? 'its saved versions' : 'any saved versions'}
            {comments > 0 && ` and ${comments} comment${comments === 1 ? '' : 's'}`}. Messages it was sent with keep their text, but the
            agent can no longer open it.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => artifact && onDelete(artifact)}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
