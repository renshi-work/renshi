import { ListFilterIcon } from 'lucide-react'
import type { NotificationApp, NotificationFilter } from '../shared'
import { Button } from '@renshi/design/components/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { notificationsApps } from './apps'
import { kindChoices, toggled } from './list'

const stay = (e: Event) => e.preventDefault()

/** The filter button: unread only, the app (from two on), the type. Stays open while ticking. */
export function NotificationFilterMenu({
  apps,
  filter,
  changed,
  open,
  onOpenChange,
  onChange
}: {
  apps: NotificationApp[]
  filter: NotificationFilter
  /** Something is ticked besides what the tab itself filters: a dot on the button. */
  changed: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onChange: (filter: NotificationFilter) => void
}) {
  const { AppLogo, useAppIcons } = notificationsApps()
  const icons = useAppIcons()
  const kinds = kindChoices(apps)
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Filter" className="relative">
          <ListFilterIcon />
          {changed && <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-info" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {/* Archived ones are all read. */}
        {filter.archived !== 'only' && (
          <DropdownMenuCheckboxItem checked={filter.unread} onSelect={stay} onCheckedChange={(unread) => onChange({ ...filter, unread })}>
            Unread only
          </DropdownMenuCheckboxItem>
        )}
        {apps.length > 1 && (
          <>
            {filter.archived !== 'only' && <DropdownMenuSeparator />}
            <DropdownMenuGroup>
              <DropdownMenuLabel>App</DropdownMenuLabel>
              {apps.map(({ app, name }) => (
                <DropdownMenuCheckboxItem
                  key={app}
                  checked={filter.apps.includes(app)}
                  onSelect={stay}
                  onCheckedChange={() => onChange({ ...filter, apps: toggled(filter.apps, [app]) })}
                >
                  <AppLogo icon={icons[app]} name={name} />
                  {name}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuGroup>
          </>
        )}
        {kinds.length > 0 && (
          <>
            {(filter.archived !== 'only' || apps.length > 1) && <DropdownMenuSeparator />}
            <DropdownMenuGroup>
              <DropdownMenuLabel>Type</DropdownMenuLabel>
              {kinds.map(({ label, keys }) => (
                <DropdownMenuCheckboxItem
                  key={label}
                  checked={keys.every((k) => filter.kinds.includes(k))}
                  onSelect={stay}
                  onCheckedChange={() => onChange({ ...filter, kinds: toggled(filter.kinds, keys) })}
                >
                  {label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
