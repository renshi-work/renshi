import { useState } from 'react'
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
import type { RoutineState } from '../shared'
import { deleteWords } from './status'

/** "Delete “X”?": it never runs again, the sessions it started stay. */
export function DeleteRoutineDialog({
  asked,
  onDelete,
  onClose
}: {
  /** `sessions`: how many of those it started are still there. */
  asked: { routine: RoutineState; sessions: number } | null
  onDelete: (routine: RoutineState) => void
  onClose: () => void
}) {
  // What it says stays while it fades out.
  const [shown, setShown] = useState(asked)
  if (asked && asked !== shown) setShown(asked)
  return (
    <AlertDialog open={!!asked} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{shown?.routine.name}”?</AlertDialogTitle>
          <AlertDialogDescription>{deleteWords(shown?.sessions ?? 0)}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => shown && onDelete(shown.routine)}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
