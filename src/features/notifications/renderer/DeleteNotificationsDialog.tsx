import { useState } from 'react'
import type { AppNotification, NotificationApp } from '../shared'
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
import { deleteNotifications, serviceNames } from './list'

/** Delete all and Delete all read ask first: how many, and where else they go. Cancel has the focus. */
export function DeleteNotificationsDialog({
  asked,
  apps,
  container,
  onDelete,
  onClose
}: {
  asked: { list: AppNotification[]; read: boolean } | null
  /** The apps they come from: those that delete in their service say so. */
  apps: NotificationApp[]
  /** The Notifications screen: the dialog and its scrim stay inside it. */
  container: HTMLElement | null
  /** Confirmed, before they go. */
  onDelete: (list: AppNotification[]) => void
  onClose: () => void
}) {
  // What it says stays while it fades out.
  const [shown, setShown] = useState(asked)
  if (asked && asked !== shown) setShown(asked)
  const count = shown?.list.length ?? 0
  const elsewhere = (shown?.list ?? []).filter((n) => apps.find((a) => a.app === n.app)?.deletes)
  return (
    <AlertDialog open={!!asked} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent size="sm" container={container}>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Delete {count} {shown?.read ? 'read ' : ''}notification{count === 1 ? '' : 's'}?
          </AlertDialogTitle>
          <AlertDialogDescription className={elsewhere.length ? undefined : 'sr-only'}>
            {elsewhere.length ? `Also deleted in ${serviceNames(elsewhere)}.` : 'They leave the list.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              if (!shown) return
              onDelete(shown.list)
              void deleteNotifications(shown.list)
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
