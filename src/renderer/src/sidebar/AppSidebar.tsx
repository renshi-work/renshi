import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { AlarmClockIcon, BellIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, FolderPlusIcon, SearchIcon, SquarePenIcon, XIcon } from 'lucide-react'
import type { Project } from '../../../shared/core/projects'
import type { ProviderStatus } from '../../../features/agents/shared'
import type { SessionMeta } from '../../../shared/core/sessions'
import { AppViewLogo, placedViews } from '../../../features/apps/renderer'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarMenu, SidebarTrigger } from '@renshi/design/components/sidebar'
import { AddProjectMenu } from '@/sidebar/AddProjectMenu'
import type { AddProjectKind } from '@/lib/add-project'
import { useKeyHints } from '@/hooks/use-key-hints'
import { useSettings } from '@/hooks/use-settings'
import { ProjectChip } from '@/sidebar/ProjectChip'
import type { ProjectAction } from '@/sidebar/ProjectMenuItems'
import { projectsNeedingYou } from '@/sidebar/project-menu'
import { registerSearchField } from '@/sidebar/search-focus'
import { SessionCard } from '@/sidebar/SessionCard'
import type { SessionAction } from '@/sidebar/SessionMenuItems'
import { SidebarFooterBar } from '@/sidebar/SidebarFooterBar'
import { SidebarViewsRow } from '@/sidebar/SidebarViewsRow'
import { matchesQuery, placeName, sessionShortcuts, sidebarSessions } from '@/lib/sessions'
import { PREFS, readPref, writePref } from '@/lib/prefs'
import type { SettingsPageId } from '@/settings/page-ids'
import { cn } from '@/lib/utils'

/** Settled sessions listed at a time; "Show N more" adds as many. */
const SETTLED_PAGE = 20

/** A full screen the search offers when its name is typed: Notifications, Routines, or a view placed in the sidebar. */
type Place = { kind: 'notifications' } | { kind: 'routines' } | { kind: 'view'; view: ReturnType<typeof placedViews>[number] }

/** A group's open state, remembered (`PREFS`). */
function useOpenPref(key: typeof PREFS.workingOpen | typeof PREFS.settledOpen, fallback: boolean) {
  const [open, setOpen] = useState(() => readPref(key, (raw) => (raw === null ? undefined : raw === 'true'), fallback))
  const change = (next: boolean) => {
    setOpen(next)
    writePref(key, String(next))
  }
  return [open, change] as const
}

/** The list scrolls (more cards than room): the groups under it get a hairline. */
function useOverflows() {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = useState(false)
  useEffect(() => {
    const box = outer.current
    const content = inner.current
    if (!box || !content) return
    const observer = new ResizeObserver(() => setOverflows(box.scrollHeight > box.clientHeight + 1))
    observer.observe(box)
    observer.observe(content)
    return () => observer.disconnect()
  }, [])
  return { outer, inner, overflows }
}

/**
 * The app sidebar, as T3 Code draws it: under the title-bar row, the views row (Notifications, Routines and the views
 * placed in the sidebar, `SidebarViewsRow`), then one line with the search field, the project chip and New session;
 * then the sessions where it is the user's turn (`sidebarSessions`), Working and Settled at the bottom of the list area,
 * and the footer (Settings, the update button, `SidebarFooterBar`). Typing in the field shows the matching sessions
 * instead (and Notifications, Routines or a view by its name). An empty list says why and offers at most one button
 * (`ListEmpty`). ↑ ↓ move card by card through the list, Working and Settled, Enter opens, ← → close or open a group on
 * its header, F2 renames in place, ⌘⌫ / Delete asks to delete.
 */
export function AppSidebar({
  className,
  sessions,
  projects,
  providers,
  activeId,
  drafting,
  notifications,
  onNotifications,
  routines,
  onRoutines,
  appView,
  onAppView,
  project,
  onProject,
  renaming,
  onRenameDone,
  deleting,
  onOpen,
  onNew,
  onSettings,
  onPalette,
  onFeedback,
  onAction,
  onAddProject,
  onProjectAction
}: {
  className?: string
  sessions: SessionMeta[]
  projects: Project[]
  providers: ProviderStatus[]
  activeId: string | null
  /** The new session page is showing: its button is lit. */
  drafting: boolean
  /** The Notifications screen is showing. */
  notifications: boolean
  onNotifications: () => void
  /** The Routines screen is showing. */
  routines: boolean
  onRoutines: () => void
  /** The id of the sidebar view shown full screen. */
  appView?: string
  onAppView: (installation: string, view: string) => void
  /** The project chosen in the chip (a Project.path), null for All projects. */
  project: string | null
  onProject: (path: string | null) => void
  /** The session whose title is a text field. */
  renaming: string | null
  /** The new title, or null when cancelled or unchanged. */
  onRenameDone: (id: string, title: string | null) => void
  /** Sessions whose folder is being removed. */
  deleting: ReadonlySet<string>
  onOpen: (session: SessionMeta) => void
  onNew: () => void
  onSettings: (page?: SettingsPageId) => void
  /** Opens the command palette. */
  onPalette: () => void
  /** Send feedback; absent in a build that cannot send it. */
  onFeedback?: () => void
  onAction: (action: SessionAction, session: SessionMeta) => void
  onAddProject: (kind: AddProjectKind) => void
  onProjectAction: (action: ProjectAction, path: string) => void
}) {
  const settings = useSettings()
  const [query, setQuery] = useState('')
  const [workingOpen, setWorkingOpen] = useOpenPref(PREFS.workingOpen, true)
  const [settledOpen, setSettledOpen] = useOpenPref(PREFS.settledOpen, false)
  const [settledShown, setSettledShown] = useState(SETTLED_PAGE)
  const field = useRef<HTMLInputElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const { outer, inner, overflows } = useOverflows()
  useEffect(() => {
    registerSearchField(field.current)
    return () => registerSearchField(null)
  }, [])

  const searching = !!query.trim()
  // ⌘1…⌘9 while ⌘ (Ctrl) is held; not over search results, whose order is not the keys'.
  const keyHints = useKeyHints() && !searching
  const shortcuts = sessionShortcuts(sessions, project)
  // A session being renamed always shows, whatever the chip, the search or the groups' state hide.
  const renamed = renaming ? sessions.find((s) => s.id === renaming) : undefined
  let groups = sidebarSessions(sessions, projects, { project, query })
  if (renamed && ![groups.list, groups.working, groups.settled].some((g) => g.includes(renamed)))
    groups = sidebarSessions(sessions, projects, { project: null, query: '' })
  const { list, working, settled } = groups
  const showWorking = workingOpen || (!!renamed && working.includes(renamed))
  const showSettled = settledOpen || (!!renamed && settled.includes(renamed))
  const settledLimit = Math.max(settledShown, renamed ? settled.indexOf(renamed) + 1 : 0)

  const places: Place[] = searching
    ? [
        ...(matchesQuery('Notifications', query) ? [{ kind: 'notifications' as const }] : []),
        ...(matchesQuery('Routines', query) ? [{ kind: 'routines' as const }] : []),
        ...placedViews(settings, 'sidebar')
          .filter(({ view }) => matchesQuery(view.name, query))
          .map((view) => ({ kind: 'view' as const, view }))
      ]
    : []
  const openPlace = (place: Place) => {
    if (place.kind === 'notifications') return onNotifications()
    if (place.kind === 'routines') return onRoutines()
    onAppView(place.view.installation.id, place.view.view.id)
  }
  const placeShown = (place: Place) => (place.kind === 'view' ? appView === place.view.view.id : place.kind === 'routines' ? routines : notifications)

  const navItems = () => [...(content.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? [])]

  const onFieldKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      navItems()[0]?.focus()
    } else if (e.key === 'Enter' && searching) {
      e.preventDefault()
      const first = places[0] ?? [...list, ...working, ...settled][0]
      if (!first) return
      if ('kind' in first) openPlace(first)
      else onOpen(first)
    } else if (e.key === 'Escape') {
      // Esc here only clears the field (not what Esc does elsewhere: leaving Settings).
      e.preventDefault()
      e.stopPropagation()
      if (query) setQuery('')
      else e.currentTarget.blur()
    }
  }

  // The list's keys (`data-nav`: the cards, the groups' headers, the results): arrows between them, and on a card F2,
  // ⌘⌫ / Delete; Esc goes back to the search field.
  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement
    if (!target.hasAttribute('data-nav')) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const items = navItems()
      const next = items[items.indexOf(target) + (e.key === 'ArrowDown' ? 1 : -1)]
      if (next) next.focus()
      else if (e.key === 'ArrowUp') field.current?.focus()
      return
    }
    if (e.key === 'Escape' && searching) {
      e.preventDefault()
      setQuery('')
      field.current?.focus()
      return
    }
    const id = target.closest<HTMLElement>('[data-session]')?.dataset.session
    const session = id ? sessions.find((s) => s.id === id) : undefined
    if (!session || deleting.has(session.id)) return
    if (e.key === 'F2') {
      e.preventDefault()
      onAction('rename', session)
    } else if (e.key === 'Delete' || (e.key === 'Backspace' && (e.metaKey || e.ctrlKey))) {
      e.preventDefault()
      onAction('delete', session)
    }
  }

  const cards = (shown: SessionMeta[], group: 'list' | 'working' | 'settled') => (
    <SidebarMenu className="gap-px">
      {shown.map((s) => (
        <SessionCard
          key={s.id}
          session={s}
          active={s.id === activeId}
          group={group}
          renaming={s.id === renaming}
          onRenameDone={(title) => onRenameDone(s.id, title)}
          deleting={deleting.has(s.id)}
          shortcut={shortcuts.get(s.id)}
          showShortcut={keyHints}
          onOpen={() => onOpen(s)}
          onAction={onAction}
        />
      ))}
    </SidebarMenu>
  )
  const inScope = list.length + working.length + settled.length
  const chosenName = project ? placeName(project, projects) : undefined

  return (
    <Sidebar className={className}>
      {/* The title-bar row, right of the macOS traffic lights. */}
      <SidebarHeader className="h-11 shrink-0 flex-row items-center justify-end py-0 app-drag">
        <SidebarTrigger className="app-no-drag" title="Hide sidebar" />
      </SidebarHeader>

      <SidebarViewsRow notificationsActive={notifications} onNotifications={onNotifications} routinesActive={routines} onRoutines={onRoutines} appView={appView} onAppView={onAppView} />

      <div className="shrink-0 px-2 pb-2">
        <div className="relative flex items-center gap-0.5">
          <label
            className={cn(
              'flex h-8 min-w-0 flex-1 cursor-text items-center gap-2 rounded-lg px-2 text-muted-foreground hover:bg-sidebar-accent/60',
              'has-focus-visible:bg-background has-focus-visible:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-sidebar-ring',
              searching && 'bg-background text-foreground hover:bg-background'
            )}
          >
            <SearchIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <input
              ref={field}
              type="text"
              value={query}
              placeholder="Search"
              aria-label="Search sessions"
              spellCheck={false}
              className="h-full min-w-0 flex-1 bg-transparent text-sm outline-hidden placeholder:text-muted-foreground"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onFieldKey}
            />
            {query && (
              <button
                type="button"
                title="Clear"
                aria-label="Clear the search"
                className="flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
                onClick={() => {
                  setQuery('')
                  field.current?.focus()
                }}
              >
                <XIcon className="size-3.5" />
              </button>
            )}
          </label>
          <ProjectChip
            projects={projects}
            sessions={sessions}
            value={project}
            onChange={onProject}
            onAddProject={onAddProject}
            onProjectAction={onProjectAction}
            onProjectSettings={(path) => onProjectAction('settings', path)}
            attention={!!project && [...projectsNeedingYou(sessions)].some((p) => p !== project)}
            wide
          />
          <Button
            variant="sidebar"
            size="icon-sm"
            title="New session"
            aria-label="New session"
            aria-current={drafting ? 'page' : undefined}
            onClick={onNew}
          >
            <SquarePenIcon />
          </Button>
        </div>
      </div>

      <SidebarContent ref={content} className="overflow-hidden" onKeyDown={onListKey}>
        <div ref={outer} className="scrollbar-none min-h-0 flex-1 overflow-y-auto px-2 pb-1">
          <div ref={inner} className="flex min-h-full flex-col gap-px">
            {searching ? (
              <>
                {places.map((place) => (
                  <PlaceResult
                    key={place.kind === 'view' ? place.view.view.id : place.kind}
                    place={place}
                    active={placeShown(place)}
                    onOpen={() => openPlace(place)}
                  />
                ))}
                {list.length > 0 && cards(list, 'list')}
                {working.length > 0 && cards(working, 'working')}
                {settled.length > 0 && (
                  <>
                    <div className="flex h-7 shrink-0 items-center px-2.5 text-xs font-medium text-muted-foreground">Settled</div>
                    {cards(settled, 'settled')}
                  </>
                )}
                {!places.length && !inScope && (
                  <ListEmpty
                    icon={<SearchIcon />}
                    title="No session matches"
                    description={project ? 'Try another word, or All projects in the chip.' : 'Try another word.'}
                  />
                )}
              </>
            ) : projects.length === 0 && sessions.length === 0 ? (
              <ListEmpty icon={<FolderPlusIcon />} title="No project yet" description="Add a project folder to start testing it with an agent.">
                <AddProjectMenu onAdd={onAddProject}>
                  <Button variant="outline" size="sm">
                    <FolderPlusIcon data-icon="inline-start" />
                    Add project
                  </Button>
                </AddProjectMenu>
              </ListEmpty>
            ) : inScope === 0 ? (
              <ListEmpty
                icon={<SquarePenIcon />}
                title={project ? 'No session in this project' : 'No session yet'}
                description={`Start one to test ${chosenName ?? 'a project'} with an agent.`}
              >
                <Button variant="outline" size="sm" onClick={onNew}>
                  <SquarePenIcon data-icon="inline-start" />
                  New session
                </Button>
              </ListEmpty>
            ) : list.length === 0 && working.length === 0 ? (
              <ListEmpty
                icon={<CheckIcon />}
                title="All settled"
                description={`Every session${chosenName ? ` of ${chosenName}` : ''} is done. Find them under Settled.`}
              />
            ) : (
              cards(list, 'list')
            )}
          </div>
        </div>

        {!searching && (working.length > 0 || settled.length > 0) && (
          // Under the list, at the bottom of the area: Working, then Settled. It scrolls on its own past half the height.
          <div className={cn('scrollbar-none flex max-h-1/2 shrink-0 flex-col overflow-y-auto px-2 pb-1', overflows && 'border-t border-sidebar-border pt-1')}>
            {working.length > 0 && (
              <>
                <GroupHeader label="Working" count={working.length} open={showWorking} onOpenChange={setWorkingOpen} />
                {showWorking && cards(working, 'working')}
              </>
            )}
            {settled.length > 0 && (
              <>
                <GroupHeader label="Settled" count={settled.length} open={showSettled} onOpenChange={setSettledOpen} />
                {showSettled && (
                  <>
                    {cards(settled.slice(0, settledLimit), 'settled')}
                    {settled.length > settledLimit && (
                      <button
                        type="button"
                        data-nav=""
                        className="flex h-7 shrink-0 items-center rounded-md px-2.5 text-left text-xs text-muted-foreground outline-hidden hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset"
                        onClick={() => setSettledShown(settledLimit + SETTLED_PAGE)}
                      >
                        Show {Math.min(SETTLED_PAGE, settled.length - settledLimit)} more
                      </button>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        )}
      </SidebarContent>

      <SidebarFooter className="p-0 pt-1">
        <SidebarFooterBar providers={providers} onSettings={onSettings} onPalette={onPalette} onFeedback={onFeedback} />
      </SidebarFooter>
    </Sidebar>
  )
}

/** Working's and Settled's line: the name, the count and a chevron; a click, ← or → closes or opens the group. */
function GroupHeader({ label, count, open, onOpenChange }: { label: string; count: number; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <button
      type="button"
      data-nav=""
      aria-expanded={open}
      className="flex h-7 w-full shrink-0 items-center gap-1.5 rounded-md px-2.5 text-left text-xs font-medium text-muted-foreground outline-hidden hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset"
      onClick={() => onOpenChange(!open)}
      onKeyDown={(e) => {
        if ((e.key === 'ArrowLeft' && open) || (e.key === 'ArrowRight' && !open)) {
          e.preventDefault()
          onOpenChange(!open)
        }
      }}
    >
      {label}
      <span className="ml-auto tabular-nums">{count}</span>
      {open ? <ChevronDownIcon aria-hidden className="size-3.5" /> : <ChevronRightIcon aria-hidden className="size-3.5" />}
    </button>
  )
}

/** Notifications, Routines or a view, offered first when the search names it. */
function PlaceResult({ place, active, onOpen }: { place: Place; active: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      data-nav=""
      aria-current={active ? 'page' : undefined}
      className="flex h-9 w-full min-w-0 shrink-0 items-center gap-2 rounded-lg px-2.5 text-left text-sm text-sidebar-foreground outline-hidden hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset aria-[current=page]:bg-sidebar-accent"
      onClick={onOpen}
    >
      {place.kind === 'notifications' ? (
        <BellIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      ) : place.kind === 'routines' ? (
        <AlarmClockIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      ) : (
        <AppViewLogo installation={place.view.installation} />
      )}
      <span className="truncate">{place.kind === 'view' ? place.view.view.name : place.kind === 'routines' ? 'Routines' : 'Notifications'}</span>
    </button>
  )
}

/**
 * Why the list is empty, centred in the list area: an icon on a soft tile, a short message, one muted line and at most
 * one button (`children`). The same pattern for a first launch, a project with no session, everything settled and a
 * search with no result.
 */
function ListEmpty({ icon, title, description, children }: { icon: ReactNode; title: string; description: string; children?: ReactNode }) {
  return (
    <Empty className="gap-3 px-4 py-6">
      <EmptyHeader className="gap-1">
        <EmptyMedia variant="icon" className="size-10 rounded-xl text-muted-foreground [&_svg:not([class*='size-'])]:size-5">
          {icon}
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription className="text-xs/relaxed">{description}</EmptyDescription>
      </EmptyHeader>
      {children && <EmptyContent>{children}</EmptyContent>}
    </Empty>
  )
}
