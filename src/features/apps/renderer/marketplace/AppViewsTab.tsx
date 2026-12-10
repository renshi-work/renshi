import { Fragment } from 'react'
import { PlusIcon } from 'lucide-react'
import type { AppInstallation } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { Card } from '@renshi/design/components/card'
import { Empty, EmptyDescription, EmptyHeader } from '@renshi/design/components/empty'
import { ItemSeparator } from '@renshi/design/components/item'
import { AppViewRow } from './AppViewRow'
import { appViewActions } from '../views/app-views'

/** An installation's views: one row each, and Add view (the app at its start page). */
export function AppViewsTab({ installation, icon, onAdd }: { installation: AppInstallation; icon?: string; onAdd: () => void }) {
  return (
    <section className="flex flex-col gap-2">
      <Button variant="outline" size="sm" className="self-end" onClick={onAdd}>
        <PlusIcon data-icon="inline-start" />
        Add view
      </Button>
      <Card className="gap-0 py-0">
        {installation.views.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyDescription>No views yet</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          installation.views.map((view, i) => (
            <Fragment key={view.id}>
              {i > 0 && <ItemSeparator className="my-0" />}
              <AppViewRow installation={installation} view={view} icon={icon} onOpen={() => appViewActions()?.openView(installation.id, view)} />
            </Fragment>
          ))
        )}
      </Card>
    </section>
  )
}
