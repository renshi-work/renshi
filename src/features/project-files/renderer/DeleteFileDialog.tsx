import { IS_WINDOWS } from '../../../shared/core/platform'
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
import { MiddleText } from '@/components/MiddleText'
import { usePane } from '@/lib/pane-context'
import { baseName } from '@/workspace/list-tab'

const TRASH = IS_WINDOWS ? 'Recycle Bin' : 'trash'

/** Asks before a file or folder of the session's folder goes to the system's trash, over the Files tab. */
export function DeleteFileDialog({
  entry,
  onDelete,
  onClose
}: {
  entry: { path: string; folder: boolean } | null
  onDelete: (entry: { path: string; folder: boolean }) => void
  onClose: () => void
}) {
  const pane = usePane()
  const name = entry ? baseName(entry.path) : ''
  return (
    <AlertDialog open={!!entry} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent size="sm" container={pane}>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex max-w-full min-w-0">
            Delete&nbsp;
            <MiddleText text={name} className="min-w-0" />?
          </AlertDialogTitle>
          <AlertDialogDescription>{entry?.folder ? `The folder and everything in it go to the ${TRASH}.` : `It goes to the ${TRASH}.`}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => entry && onDelete(entry)}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
