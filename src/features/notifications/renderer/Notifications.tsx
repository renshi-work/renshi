import { useEffect, useRef, useState } from 'react'
import { ArchiveIcon, BellIcon, MailOpenIcon, MoreHorizontalIcon, SearchIcon, SettingsIcon, Trash2Icon } from 'lucide-react'
import type { NotificationFilter, NotificationView } from '../shared'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renshi/design/components/input-group'
import { notificationsApps } from './apps'
import { NotificationFilterChips } from './NotificationFilterChips'
import { NotificationFilterMenu } from './NotificationFilterMenu'
import { NotificationsPane } from './NotificationsPane'
import { NotificationTroubleLine } from './NotificationTroubleLine'
import { NotificationViewTabs } from './NotificationViewTabs'
import { SidebarToggle } from '@/components/SidebarToggle'
import { TitleBarSpacer } from '@/components/TitleBarSpacer'
import { useNotifications } from './use-notifications'
import { useSettings } from '@/hooks/use-settings'
import { registerFindHost } from '../../find/renderer'
import {
  ALL_VIEW,
  ARCHIVED_VIEW,
  appNameOf,
  archivableRead,
  markRead,
  openNotifications,
  predefinedViews,
  sameFilter,
  setNotificationsPlace,
  shownNotifications,
  tabCount,
  useNotificationsPlace
} from './list'
import { shortcutLabel } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'

/**
 * What the installed apps report, laid out like a mail inbox (`NotificationsPane`): the list on the left under the
 * screen's title row, tabs (All, Unread, Mentions, saved views), search and filters; the open one on the right.
 */
export function Notifications({ onSettings }: { onSettings: () => void }) {
  const { items, apps, trouble } = useNotifications()
  const place = useNotificationsPlace()
  const { selected, view, filter, searching } = place
  const settings = useSettings()
  const appParts = notificationsApps()
  const icons = appParts.useAppIcons()

  const shown = shownNotifications(items, apps, place)
  const predefined = predefinedViews(apps)
  const saved = settings.notifications.views
  const savedView = saved.find((v) => v.id === view)
  const tabFilter = (savedView ?? predefined.find((v) => v.id === view) ?? predefined[0]).filter
  const changed = !sameFilter(filter, tabFilter)
  const unread = shown.filter((n) => !n.read)
  const read = shown.filter((n) => n.read)

  const [filtering, setFiltering] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const narrowTo = (next: NotificationFilter) => setNotificationsPlace({ filter: next, together: [], lead: null })
  const pick = (v: NotificationView) => {
    setNotificationsPlace({ view: v.id, filter: v.filter, searching: false, together: [], lead: null, ...(v.id !== ALL_VIEW && { selected: null }) })
  }

  // ⌘F searches the list.
  useEffect(
    () =>
      registerFindHost({
        command: (command) => {
          if (command.type !== 'find') return
          setNotificationsPlace({ searching: true })
          search.current?.focus()
          search.current?.select()
        }
      }),
    []
  )
  const searchShown = searching || !!filter.query

  const narrowed = !!filter.query.trim() || filter.unread || filter.apps.length > 0 || filter.kinds.length > 0
  const refused = trouble.filter((t) => t.kind === 'refused')
  const unreachable = trouble.filter((t) => t.kind === 'unreachable')

  return (
    <NotificationsPane
      items={items}
      shown={shown}
      apps={apps}
      icons={icons}
      place={place}
      setPlace={setNotificationsPlace}
      onOpen={(n) => appParts.open(n.installation, n.page)}
      archivable
      marksArchived={filter.archived === 'any'}
      renderPage={(installation, path) => {
        const found = settings.apps?.find((a) => a.id === installation)
        return found ? <appParts.AppPage installation={installation} version={found.updatedAt ?? 0} path={path} /> : null
      }}
      empty={
        <Empty className="border-none pt-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">{view === ARCHIVED_VIEW && !narrowed ? <ArchiveIcon /> : <BellIcon />}</EmptyMedia>
            <EmptyTitle>{narrowed ? 'Nothing matches' : view === ARCHIVED_VIEW ? 'Nothing archived' : 'No notifications'}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      }
      head={({ askDelete, archiveRead, narrow }) => (
        <>
          <header className="flex h-11 shrink-0 items-center gap-0.5 border-b pr-2 app-drag">
            <SidebarToggle />
            <h1 className="pr-1 pl-4 text-sm font-semibold">Notifications</h1>
            <div className="flex flex-1 items-center gap-0.5 app-no-drag">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="More">
                    <MoreHorizontalIcon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-64">
                  <DropdownMenuItem disabled={!unread.length} onSelect={() => void markRead(unread, true)}>
                    <MailOpenIcon />
                    Mark all as read
                    <DropdownMenuShortcut>{shortcutLabel('alt+u')}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={!archivableRead(shown).length} onSelect={archiveRead}>
                    <ArchiveIcon />
                    Archive all read
                    <DropdownMenuShortcut>{shortcutLabel('shift+e')}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={!shown.length} onSelect={() => askDelete(shown, false)}>
                    <Trash2Icon />
                    Delete all
                    <DropdownMenuShortcut>{shortcutLabel('alt+shift+backspace')}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={!read.length} onSelect={() => askDelete(read, true)}>
                    <Trash2Icon />
                    Delete all read
                    <DropdownMenuShortcut>{shortcutLabel('shift+backspace')}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={onSettings}>
                    <SettingsIcon />
                    Notification settings
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Search"
                aria-pressed={searchShown}
                className={cn('ml-auto', searchShown && 'bg-muted')}
                onClick={() => setNotificationsPlace(searchShown ? { searching: false, filter: { ...filter, query: '' } } : { searching: true })}
              >
                <SearchIcon />
              </Button>
              <NotificationFilterMenu
                apps={apps}
                filter={filter}
                changed={changed && (filter.unread || filter.apps.length > 0 || filter.kinds.length > 0)}
                open={filtering}
                onOpenChange={setFiltering}
                onChange={narrowTo}
              />
            </div>
            {narrow && <TitleBarSpacer />}
          </header>
          <NotificationViewTabs
            predefined={predefined}
            saved={saved}
            active={view}
            count={(v) => tabCount(v, items, apps)}
            onPick={pick}
            onEditFilters={(v) => {
              if (view !== v.id) pick(v)
              setFiltering(true)
            }}
            onDeleted={(v) => view === v.id && openNotifications(selected)}
          />
          {searchShown && (
            <div className="shrink-0 border-b px-2 py-1.5">
              <InputGroup className="h-7">
                <InputGroupAddon>
                  <SearchIcon />
                </InputGroupAddon>
                <InputGroupInput
                  ref={search}
                  autoFocus={searching}
                  placeholder="Search"
                  aria-label="Search notifications"
                  value={filter.query}
                  onChange={(e) => narrowTo({ ...filter, query: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setNotificationsPlace({ searching: false, filter: { ...filter, query: '' } })
                  }}
                />
              </InputGroup>
            </div>
          )}
          {changed && (
            <NotificationFilterChips
              apps={apps}
              filter={filter}
              view={savedView}
              onChange={narrowTo}
              onSaved={(v) => setNotificationsPlace({ view: v.id, filter: v.filter })}
            />
          )}
          {refused.map((t) => (
            <NotificationTroubleLine key={t.installation} trouble={t} appName={appNameOf(apps, t.app)} />
          ))}
        </>
      )}
      below={unreachable.map((t) => (
        <NotificationTroubleLine key={t.installation} trouble={t} appName={appNameOf(apps, t.app)} />
      ))}
    />
  )
}
