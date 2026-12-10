import { useEffect, useState } from 'react'
import { FolderOpenIcon, RotateCcwIcon } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger
} from '@renshi/design/components/alert-dialog'
import { Button } from '@renshi/design/components/button'
import { SettingRow } from '@/settings/SettingRow'
import { SettingsPage } from '@/settings/SettingsPage'
import { settingsClient } from '@/lib/clients'
import { ignore, report } from '@/lib/report'

export function AdvancedSettings() {
  const [paths, setPaths] = useState<{ data: string; settings: string } | null>(null)
  useEffect(() => {
    void settingsClient.paths().then(setPaths).catch(ignore)
  }, [])

  return (
    <SettingsPage title="Advanced">
      <SettingRow
        id="settings-file"
        label="Settings file"
        description={<span className="font-mono text-xs">{paths?.settings}</span>}
      >
        <Button variant="outline" size="sm" onClick={() => report(settingsClient.openTarget('settings-file'), 'Could not open the settings file')}>
          <FolderOpenIcon data-icon="inline-start" />
          Open
        </Button>
      </SettingRow>
      <SettingRow
        id="data-folder"
        label="Data folder"
        description={
          <>
            Sessions, findings and each session's browser data.
            <span className="block font-mono text-xs">{paths?.data}</span>
          </>
        }
      >
        <Button variant="outline" size="sm" onClick={() => report(settingsClient.openTarget('data-folder'), 'Could not open the data folder')}>
          <FolderOpenIcon data-icon="inline-start" />
          Open
        </Button>
      </SettingRow>
      <SettingRow
        id="reset"
        label="Reset all settings"
        description="Restores every setting on these pages, including project notes and environment variables. Sessions are kept."
      >
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" size="sm">
              <RotateCcwIcon data-icon="inline-start" />
              Reset…
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent size="sm">
            <AlertDialogHeader>
              <AlertDialogTitle>Reset all settings?</AlertDialogTitle>
              <AlertDialogDescription>
                Project notes, environment variables and executable paths are deleted too. This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => report(settingsClient.reset(), 'Could not reset the settings')}>
                Reset
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SettingRow>
    </SettingsPage>
  )
}
