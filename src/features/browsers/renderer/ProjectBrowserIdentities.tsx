import { ChevronRightIcon, GlobeIcon } from 'lucide-react'
import { BrowserKindMark } from './BrowserKindMark'
import { identityLastUsed, projectIdentities } from './identities'
import { Button } from '@renshi/design/components/button'
import { useSettings } from '@/hooks/use-settings'

/** The list's columns: name, last used, chevron. */
const ROW = 'grid h-12 grid-cols-[minmax(0,1fr)_8rem_1rem] items-center gap-4 px-4 text-sm'

/**
 * The browser identities given to a project (its Browser tab), read only: each row opens the identity's page in
 * Settings → Browser, where it is edited and given to projects; "Manage identities…" opens that page's list.
 */
export function ProjectBrowserIdentities({ cwd, onOpen }: { cwd: string; onOpen: (identity?: string) => void }) {
  const rows = projectIdentities(useSettings(), cwd)
  return (
    <>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No identities</p>
      ) : (
        <div className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
          {rows.map(({ identity }) => (
            <button
              key={identity.id}
              type="button"
              className={`${ROW} text-left outline-none hover:bg-muted/50 focus-visible:bg-muted/50`}
              onClick={() => onOpen(identity.id)}
            >
              <span className="flex min-w-0 items-center gap-2.5 font-medium">
                <BrowserKindMark kind="identity" />
                <span className="truncate">{identity.name}</span>
              </span>
              <span className="truncate text-muted-foreground">{identityLastUsed(identity)}</span>
              <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground" />
            </button>
          ))}
        </div>
      )}
      <div>
        <Button variant="outline" size="sm" onClick={() => onOpen()}>
          <GlobeIcon data-icon="inline-start" />
          Manage identities…
        </Button>
      </div>
    </>
  )
}
