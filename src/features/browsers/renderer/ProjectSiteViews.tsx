import { useState } from 'react'
import { PencilIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { useSettings } from '@/hooks/use-settings'
import { report } from '@/lib/report'
import { removeSiteView, renameSiteView } from './site-view-actions'
import { listedSiteViews } from './site-views'
import { SiteViewIcon } from './SiteViewIcon'
import { SiteViewNameField } from './SiteViewNameField'

/** The list's columns: name, identity and site, actions. */
const ROW = 'grid h-12 grid-cols-[minmax(0,1fr)_minmax(0,14rem)_auto] items-center gap-4 px-4 text-sm'

/**
 * The project's site views (its Browser tab, "Views"): each with its favicon, name, identity and site, Rename (in place)
 * and Remove. They are added from a browser's address bar ("Add as a view").
 */
export function ProjectSiteViews({ cwd }: { cwd: string }) {
  const settings = useSettings()
  const views = listedSiteViews(settings, cwd)
  const [renaming, setRenaming] = useState<string | null>(null)
  if (!views.length) return <p className="text-sm text-muted-foreground">No views. Add one from a browser on an identity: Add as a view, at the end of its address bar.</p>
  return (
    <div className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
      {views.map((view) => {
        const identity = settings.browserIdentities.find((i) => i.id === view.identity)?.name
        let site = view.url
        try {
          site = new URL(view.url).host
        } catch {
          // Saved checked: kept as it is.
        }
        return (
          <div key={view.id} className={ROW}>
            <span className="flex min-w-0 items-center gap-2.5 font-medium">
              <SiteViewIcon view={view} />
              {renaming === view.id ? (
                <SiteViewNameField
                  name={view.name}
                  onDone={(name) => {
                    setRenaming(null)
                    if (name) report(renameSiteView(cwd, view.id, name), 'Could not rename the view')
                  }}
                />
              ) : (
                <span className="truncate">{view.name}</span>
              )}
            </span>
            <span className="truncate text-muted-foreground">
              {identity ? `${identity} · ${site}` : site}
            </span>
            <span className="flex items-center gap-1">
              <Button variant="ghost" size="icon-sm" aria-label={`Rename ${view.name}`} onClick={() => setRenaming(view.id)}>
                <PencilIcon />
              </Button>
              <Button variant="ghost-destructive" size="icon-sm" aria-label={`Remove ${view.name}`} onClick={() => report(removeSiteView(cwd, view), 'Could not remove the view')}>
                <Trash2Icon />
              </Button>
            </span>
          </div>
        )
      })}
    </div>
  )
}
