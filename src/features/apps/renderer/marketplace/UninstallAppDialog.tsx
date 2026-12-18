import type { AppInstallation, AppManifest } from '../../shared'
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
import { uninstallLine } from './app-facts'

/** Uninstall ‹name›?, saying what goes with it and what stays (`uninstallLine`). */
export function UninstallAppDialog({
  installation,
  manifest,
  skills,
  others,
  open,
  onOpenChange
}: {
  installation: AppInstallation
  /** Undefined when its files are gone. */
  manifest: AppManifest | undefined
  /** How many skills it brings. */
  skills: number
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
          <AlertDialogDescription>{uninstallLine(manifest, { views: installation.views.length, skills, others })}</AlertDialogDescription>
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
