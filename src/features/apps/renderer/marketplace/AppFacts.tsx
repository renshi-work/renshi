import type { ReactNode } from 'react'
import { FolderGit2Icon, TriangleAlertIcon } from 'lucide-react'
import type { AppListing } from '../../shared'
import { Avatar, AvatarFallback } from '@renshi/design/components/avatar'
import { Badge } from '@renshi/design/components/badge'
import { useSettings } from '@/hooks/use-settings'
import { appFactLine, appLicense, appPublisher, appSource, isOwnUnshared } from './app-facts'

/** The publisher's initial: the user's own name's for "You", "U" for an unknown one. */
function PublisherInitial({ app }: { app: AppListing }) {
  const settings = useSettings()
  const name = isOwnUnshared(app) ? settings.userName || 'You' : (appPublisher(app) ?? 'U')
  return (
    <Avatar className="size-4" aria-hidden>
      <AvatarFallback>
        <span className="text-xs uppercase">{name.trim().charAt(0)}</span>
      </AvatarFallback>
    </Avatar>
  )
}

/** Who publishes an app, with its initial: "Neocap SRL", "Mara Keller", "You"; "Unknown" with no initial. */
export function AppPublisher({ app }: { app: AppListing }) {
  const name = appPublisher(app)
  if (!name) return <span>Unknown</span>
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <PublisherInitial app={app} />
      <span className="truncate">{name}</span>
    </span>
  )
}

/** The card's last line: "‹publisher› · ‹source› · ‹license›". */
export function AppFactLine({ app }: { app: AppListing }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <PublisherInitial app={app} />
      <span className="truncate">{appFactLine(app).join(' · ')}</span>
    </span>
  )
}

/** On the card of an app from somebody else's repository. */
export function NotReviewedBadge() {
  return <Badge variant="outline">Not reviewed by Renshi</Badge>
}

/** Source, Publisher and License as rows, in Install and Make my own copy. */
export function AppFactRows({ app }: { app: AppListing }) {
  const source = appSource(app)
  return (
    <dl className="flex flex-col gap-1 text-sm">
      <FactRow label="Source">
        {source.kind === 'repository' && <FolderGit2Icon className="size-4 shrink-0 text-muted-foreground" />}
        <span className="truncate">{source.text}</span>
      </FactRow>
      <FactRow label="Publisher">
        <span className="truncate">{appPublisher(app) ?? 'Unknown'}</span>
      </FactRow>
      <FactRow label="License">
        <span className="truncate">{appLicense(app)}</span>
      </FactRow>
    </dl>
  )
}

function FactRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <dt className="w-20 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 items-center gap-1.5">{children}</dd>
    </div>
  )
}

/** Under the rows, for an app from somebody else's repository. */
export function NotReviewed() {
  return (
    <p className="flex items-start gap-2 text-sm">
      <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" />
      Not reviewed by Renshi
    </p>
  )
}

/** The rows, then the label when it applies. */
export function AppFactsBlock({ app }: { app: AppListing }) {
  return (
    <div className="flex flex-col gap-2">
      <AppFactRows app={app} />
      {app.unreviewed && <NotReviewed />}
    </div>
  )
}
