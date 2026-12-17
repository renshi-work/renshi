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
import { nameList } from './identities'

/** "Delete Admin?": its browsers close and its sign-ins go, for every project that uses it; links opening on it need another browser. */
export function DeleteIdentityDialog({
  identity,
  onDelete,
  onClose
}: {
  /** `projects`: the names of the projects using it. */
  identity: { id: string; name: string; projects: string[] } | null
  onDelete: (id: string) => void
  onClose: () => void
}) {
  const { linksOpenIn } = useSettings()
  const linksLose = linksOpenIn.kind === 'identity' && linksOpenIn.identity === identity?.id
  return (
    <AlertDialog open={!!identity} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {identity?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Closes its browsers and deletes its sign-ins.{identity?.projects.length ? ` Used by ${nameList(identity.projects)}.` : ''}
            {linksLose && <span className="block text-foreground">Links will open in a Private browser.</span>}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => identity && onDelete(identity.id)}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
