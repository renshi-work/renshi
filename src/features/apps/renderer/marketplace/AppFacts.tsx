import type { AppListing } from '../../shared'
import { Avatar, AvatarFallback } from '@renshi/design/components/avatar'
import { Badge } from '@renshi/design/components/badge'
import { useSettings } from '@/hooks/use-settings'
import { appFactLine, appPublisher, isOwnUnshared } from './app-facts'

/** The publisher's initial: the user's own name's for "You", "U" for an unknown one. */
function PublisherInitial({ app }: { app: AppListing }) {
  const settings = useSettings()
  const name = isOwnUnshared(app) ? settings.userName || 'You' : (appPublisher(app) ?? 'U')
  return (
    <Avatar className="size-4" aria-hidden>
      <AvatarFallback className="text-xs uppercase">{name.trim().charAt(0)}</AvatarFallback>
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
