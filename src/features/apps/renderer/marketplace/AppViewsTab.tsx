import { Fragment, useState } from 'react'
import { PlusIcon } from 'lucide-react'
import { sessionsOnly, type AppInstallation, type AppManifest, type AppViewDef } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { Card } from '@renshi/design/components/card'
import { Empty, EmptyDescription, EmptyHeader } from '@renshi/design/components/empty'
import { ItemSeparator } from '@renshi/design/components/item'
import { AddViewDialog } from '../views/AddViewDialog'
import { AppViewRow } from './AppViewRow'
import { appViewActions } from '../views/app-views'

/**
 * An installation's views: one row each, and Add view. An app that goes anywhere opens at its start page, where the user
 * picks the page to add; one in sessions only has nothing to open: the view it brings is added here, once none shows it.
 */
export function AppViewsTab({ installation, manifest, icon, onAdd }: { installation: AppInstallation; manifest?: AppManifest; icon?: string; onAdd: () => void }) {
  const [adding, setAdding] = useState(false)
  const inSessions = sessionsOnly(manifest)
  const brought: AppViewDef[] = manifest?.views?.length ? manifest.views : [{ name: installation.name, path: '/' }]
  const missing = brought.find((def) => !installation.views.some((v) => v.path === def.path))
  const addable = !inSessions || !!missing
  return (
    <section className="flex flex-col gap-2">
      {addable && (
        <Button variant="outline" size="sm" className="self-end" onClick={() => (inSessions ? setAdding(true) : onAdd())}>
          <PlusIcon data-icon="inline-start" />
          Add view
        </Button>
      )}
      <Card className="gap-0 py-0">
        {installation.views.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyDescription>{inSessions ? 'No view, so your agents do not have its tools either.' : 'No views yet'}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          installation.views.map((view, i) => (
            <Fragment key={view.id}>
              {i > 0 && <ItemSeparator className="my-0" />}
              <AppViewRow
                installation={installation}
                manifest={manifest}
                view={view}
                icon={icon}
                onOpen={inSessions ? undefined : () => appViewActions()?.openView(installation.id, view)}
              />
            </Fragment>
          ))
        )}
      </Card>
      {inSessions && installation.views.length > 0 && <p className="text-sm text-muted-foreground">Your agents have its tools and skills in the same projects.</p>}
      {missing && (
        <AddViewDialog
          open={adding}
          onOpenChange={setAdding}
          installation={installation}
          slot={`views:${installation.id}`}
          path={missing.path}
          draft={{ name: missing.name, path: missing.path }}
          container={null}
        />
      )}
    </section>
  )
}
