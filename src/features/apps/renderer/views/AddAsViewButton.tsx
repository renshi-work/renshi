import { useContext, useEffect } from 'react'
import { PinIcon, type LucideIcon } from 'lucide-react'
import type { AppInstallation, AppView } from '../../shared'
import { AddViewDialog } from './AddViewDialog'
import { Button } from '@renshi/design/components/button'
import { AppPaneContext, closeAddView, openAddView, useAddView } from './app-views'
import { useAppLocation } from '../host/AppBar'

/**
 * The Add view dialog of a host, in Renshi's row (`actions`), and with `button` its "Add as view"
 * button: shown on the trip from Settings or the Marketplace, on an installed app's preview and in an item's tab.
 * Elsewhere ⋯'s "Create a new view from this page…" opens the same dialog (`openAddView(slot)`), and so does the app (`addAppView`).
 * Rendered inside the app's router.
 */
export function AddAsViewButton({
  installation,
  slot,
  project,
  button = true,
  icon: Icon = PinIcon,
  name,
  onAdded
}: {
  installation: AppInstallation
  /** The host's slot: the page's title (setTitle) names the new view, and it keys the dialog. */
  slot: string
  /** The session's project, when the app shows in a session: Sessions of that project comes first. */
  project?: string
  /** The visible button; without, only the dialog (opened from ⋯). */
  button?: boolean
  icon?: LucideIcon
  /** What the place calls the page: the new view's name while the page gave no title. */
  name?: string
  /** The view was saved. */
  onAdded?: (view: AppView) => void
}) {
  const location = useAppLocation()
  const pane = useContext(AppPaneContext)
  const adding = useAddView(slot)
  // Left open when the host leaves (another tab, another screen): not open again on its return.
  useEffect(() => () => closeAddView(slot), [slot])
  return (
    <>
      {button && (
        <Button variant="outline" size="xs" onClick={() => openAddView(slot)}>
          <Icon data-icon="inline-start" />
          Add as view
        </Button>
      )}
      <AddViewDialog
        open={!!adding}
        onOpenChange={(next) => (next ? openAddView(slot) : closeAddView())}
        installation={installation}
        slot={slot}
        path={location.path}
        draft={adding?.draft}
        project={project}
        name={name}
        onAdded={onAdded}
        container={pane}
      />
    </>
  )
}
