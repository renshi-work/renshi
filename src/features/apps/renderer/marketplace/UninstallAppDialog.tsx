import type { AppInstallation } from '../../shared'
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
import { appsClient } from '../client'
import { report } from '@/lib/report'

export function UninstallAppDialog({
  installation,
  others,
  open,
  onOpenChange
}: {
  installation: AppInstallation
  /** The app has other installations. */
  others: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Uninstall {installation.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its views, its data and its keys go with it.
            {others && ' The other installations of the app stay.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => report(appsClient.uninstall(installation.id), 'Could not uninstall the app')}>
            Uninstall
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
