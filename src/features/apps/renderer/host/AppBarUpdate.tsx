import { useState } from 'react'
import { Button } from '@renshi/design/components/button'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { Spinner } from '@renshi/design/components/spinner'
import { AppVersionEntry } from '../marketplace/AppVersionEntry'
import { CopyDetailsButton } from '@/components/CopyDetailsButton'
import { useAppUpdate } from '../sharing/use-app-update'
import { useApp } from '../use-apps'
import { useSettings } from '@/hooks/use-settings'
import { newerVersions, updateFailedLine } from '../sharing/app-updates'

/** In Renshi's row of a running app with an update: a quiet Update, opening what is new and the button that takes it. */
export function AppBarUpdate({ installationId }: { installationId: string }) {
  const settings = useSettings()
  const app = useApp(settings.apps.find((a) => a.id === installationId)?.app)
  const { update, dialog } = useAppUpdate(app)
  const [open, setOpen] = useState(false)
  return (
    <>
      {app?.update && <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="xs" disabled={app.updating}>
            {app.updating ? <Spinner data-icon="inline-start" /> : <span aria-hidden className="size-1.5 rounded-full bg-info" />}
            Update
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="flex w-80 flex-col gap-3">
          <div className="flex max-h-80 flex-col gap-4 overflow-y-auto">
            {newerVersions(app).map((version) => (
              <AppVersionEntry key={version.version} version={version} />
            ))}
          </div>
          {app.updateFailed && <p className="text-sm">{updateFailedLine(app.updateFailed, settings)}</p>}
          <div className="flex justify-end gap-2">
            {app.updateFailed && <CopyDetailsButton details={app.updateFailed.details} size="sm" />}
            <Button
              size="sm"
              onClick={() => {
                setOpen(false)
                update()
              }}
            >
              Update
            </Button>
          </div>
        </PopoverContent>
      </Popover>}
      {dialog}
    </>
  )
}
