import { TriangleAlertIcon } from 'lucide-react'
import { Alert, AlertAction, AlertTitle } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { CopyDetailsButton } from '@/components/CopyDetailsButton'
import { useApp } from '../use-apps'
import { useSettings } from '@/hooks/use-settings'
import { appViewActions } from '../views/app-views'

/** Under an app's bar when its new version could not update this installation's data: the version before it runs. */
export function AppUpdateNotice({ installationId, error }: { installationId: string; error: string }) {
  const settings = useSettings()
  const installation = settings.apps.find((a) => a.id === installationId)
  const app = useApp(installation?.app)
  return (
    // eslint-disable-next-line shadcn/no-restyle -- The one alert that is a bar across its tab, edge to edge.
    <Alert className="shrink-0 rounded-none border-x-0 border-t-0 has-data-[slot=alert-action]:pr-40">
      <TriangleAlertIcon />
      <AlertTitle>The update failed. You are on the previous version, with all your data.</AlertTitle>
      <AlertAction>
        {installation && app?.owner ? (
          <Button
            size="xs"
            variant="outline"
            onClick={() =>
              appViewActions()?.edit(
                installation,
                `The latest version of the app "${installation.name}" cannot update its data, so the previous one still runs. Fix its migration: ${error}`
              )
            }
          >
            Fix with the agent
          </Button>
        ) : (
          <CopyDetailsButton details={error} />
        )}
      </AlertAction>
    </Alert>
  )
}
