import type { AppListing } from '../../shared'
import { Avatar, AvatarFallback } from '@renshi/design/components/avatar'
import { useSettings } from '@/hooks/use-settings'

/** Who made an app: "Mara Keller", "Renshi", or "You · not shared". */
export function AppAuthor({ app }: { app: AppListing }) {
  const settings = useSettings()
  const name = app.included ? 'Renshi' : app.author
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Avatar className="size-4" aria-hidden>
        <AvatarFallback className="text-xs uppercase">{(name ?? (settings.userName || 'You')).trim().charAt(0)}</AvatarFallback>
      </Avatar>
      <span className="truncate">{name ?? 'You · not shared'}</span>
    </span>
  )
}
