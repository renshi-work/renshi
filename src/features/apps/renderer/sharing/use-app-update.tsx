import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import type { AppListing } from '../../shared'
import { UpdateAppDialog } from './UpdateAppDialog'
import { useAnnounceConnectors } from '../connector/use-announce-connectors'
import { RENSHI_TOASTER } from '@/lib/toasts'
import { errorMessage } from '@/lib/errors'
import { appsClient } from '../client'

/**
 * Update, the same from a card, the app's page and Renshi's row: at once for every installation, or `dialog` first when the
 * new version needs a key. How it goes shows where the app does (`useApps`: updating, failed; `useUpdatedApps`).
 */
export function useAppUpdate(app: AppListing | undefined): { update: () => void; dialog: ReactNode } {
  const announce = useAnnounceConnectors()
  const [asking, setAsking] = useState(false)
  const update = async () => {
    if (!app?.update || app.updating) return
    if (app.update.keys.length) return setAsking(true)
    try {
      const result = await appsClient.update(app.id)
      if (result.ok) await announce(app.id, result.connectorAdded)
    } catch (err) {
      toast.error(`${app.manifest.name} was not updated`, { toasterId: RENSHI_TOASTER, description: errorMessage(err) })
    }
  }
  return { update: () => void update(), dialog: app && asking && <UpdateAppDialog app={app} open onOpenChange={setAsking} /> }
}
