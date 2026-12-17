import { PlusIcon } from 'lucide-react'
import type { AppInstallation } from '../../shared'
import { useSettings } from '@/hooks/use-settings'
import { AppHost } from '../host/AppHost'
import { AddAsViewButton } from '../views/AddAsViewButton'
import { AppViewMenuItems } from '../views/AppViewMenuItems'
import { installationLabel, setPageMissing } from '../views/app-views'
import { appPageAdded, type AppPage } from './app-pages'

/** What an item's tab is made of: its page and what that says now (`appPageState`). */
export interface AppPageTabProps {
  sessionId: string
  /** The session's project. */
  project: string
  page: AppPage
  installation: AppInstallation
  name: string
  /** The item's address on the web, when known. */
  url: string | undefined
  /** The page says its item is gone or out of reach: nothing to keep as a view. */
  missing: boolean
}

/**
 * An item's tab: its app on the page's own history, Home back to where it opened, "Add as view" in Renshi's row to keep
 * it for good (the pill has the logo and the name).
 */
export function AppPageHost({ sessionId, project, page, installation, name, url, missing }: AppPageTabProps) {
  const settings = useSettings()
  return (
    <AppHost
      key={page.id}
      source={{ kind: 'installation', installationId: installation.id }}
      version={installation.updatedAt ?? 0}
      path={page.path}
      slot={page.id}
      sessionId={sessionId}
      project={project}
      webUrl={url}
      onMissing={(gone) => setPageMissing(page.id, gone)}
      bar={{
        title: name,
        subtitle: installationLabel(settings, installation),
        home: page.path,
        actions: !missing && (
          <AddAsViewButton
            installation={installation}
            slot={page.id}
            project={project}
            icon={PlusIcon}
            name={name}
            onAdded={(view) => appPageAdded(sessionId, project, page, view)}
          />
        ),
        menu: <AppViewMenuItems installation={installation} slot={page.id} create={!missing} />,
        named: false
      }}
    />
  )
}
