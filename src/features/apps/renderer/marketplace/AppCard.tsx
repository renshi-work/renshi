import { CheckIcon } from 'lucide-react'
import type { AppListing } from '../../shared'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { AppFactLine, NotReviewedBadge } from './AppFacts'
import { AppLogo } from '../AppLogo'
import { CopyDetailsButton } from '@/components/CopyDetailsButton'
import { useAppUpdate } from '../sharing/use-app-update'
import { useSettings } from '@/hooks/use-settings'
import { UPDATING_LINE, updateFailedLine } from '../sharing/app-updates'

/**
 * An app in the Marketplace, one per line: logo, name, one line, then who publishes it, where it comes from and its license. The whole card opens the app's page;
 * its only button is the next thing to do: Install, Update, Copy details after an update that does not work, or none.
 */
export function AppCard({
  app,
  installed,
  updated,
  onOpen,
  onInstall
}: {
  app: AppListing
  /** How many installations it has. */
  installed: number
  /** Updated a moment ago. */
  updated: boolean
  onOpen: () => void
  onInstall: () => void
}) {
  const settings = useSettings()
  const { update, dialog } = useAppUpdate(app)
  const { updating, updateFailed } = app
  const outdated = installed > 0 && !!app.update
  return (
    <div className="relative flex items-center gap-4 rounded-xl border bg-card p-4 text-card-foreground transition-colors hover:bg-accent/40">
      <AppLogo icon={app.icon} name={app.manifest.name} size="lg" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 items-center gap-2">
          {/* Its hit area is the card. */}
          <button
            type="button"
            className="truncate font-medium outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-[3px] focus-visible:after:ring-ring/50"
            onClick={onOpen}
          >
            {app.manifest.name}
          </button>
          {app.unreviewed && <NotReviewedBadge />}
          {outdated && !updating ? (
            <Badge variant="info">Update</Badge>
          ) : (
            installed > 0 && (
              <Badge variant="secondary" className="tabular-nums">
                {installed === 1 ? 'Installed' : `${installed} installed`}
              </Badge>
            )
          )}
        </div>
        {updating ? (
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Spinner />
            {UPDATING_LINE}
          </span>
        ) : updated ? (
          <span className="flex items-center gap-1.5 text-sm">
            <CheckIcon className="size-4 text-success" />
            Updated
          </span>
        ) : updateFailed ? (
          <span className="flex items-baseline gap-1.5 text-sm">
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-warning" />
            {updateFailedLine(updateFailed, settings)}
          </span>
        ) : (
          app.manifest.description && <span className="truncate text-sm text-muted-foreground">{app.manifest.description}</span>
        )}
        <span className="min-w-0 text-xs text-muted-foreground">
          <AppFactLine app={app} />
        </span>
      </div>
      <div className="relative flex shrink-0 empty:hidden">
        {installed === 0 ? (
          <Button size="sm" onClick={onInstall}>
            Install
          </Button>
        ) : updateFailed && !updating ? (
          <CopyDetailsButton details={updateFailed.details} size="sm" />
        ) : (
          outdated && (
            <Button size="sm" disabled={updating} onClick={update}>
              Update
            </Button>
          )
        )}
      </div>
      {dialog}
    </div>
  )
}
