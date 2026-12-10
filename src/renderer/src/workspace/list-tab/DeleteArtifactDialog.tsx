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

/** Confirms deleting an Attachable and its files; `noun` names its kind ("download"). */
export function DeleteArtifactDialog<A extends { id: string }>({
  artifact,
  noun,
  onDelete,
  onClose
}: {
  artifact: A | null
  noun: string
  onDelete: (artifact: A) => void
  onClose: () => void
}) {
  return (
    <AlertDialog open={!!artifact} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this {artifact ? noun : 'artifact'}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its files are removed from the project&apos;s .renshi folder. Messages it was sent with keep their text, but
            the agent can no longer open its files.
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
