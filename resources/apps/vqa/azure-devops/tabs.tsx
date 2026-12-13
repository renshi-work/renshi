import { Fragment, useEffect, useState, type DragEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import {
  AppToolbar,
  AppToolbarSpacer,
  Button,
  cn,
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  Tabs,
  TabsList,
  TabsTrigger,
  toast,
  Toggle,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from '@renshi/ui'
import { addAppView, removeAppView, renameAppView, useAppViews } from '@renshi/app'
import { AlignJustifyIcon, BellIcon, GroupIcon, SlidersHorizontalIcon, ChevronDownIcon, Columns3Icon, ListFilterIcon, ListTreeIcon, PanelLeftIcon, PanelRightIcon, PencilLineIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { ado } from './data'
import { canGroup, GROUPS, hasColumns, isDefault, lanesOf, sectionsOf } from './listing'
import { attempt } from './parts'
import { useApp } from './shared'
import type { Column, Grouping, SavedQuery, View } from './types'

const TAB_DRAG = 'application/x-ado-tab'
export const viewPath = (view: { id: string }) => `/views/${view.id}`

/** The app's views: the four defaults, then the user's own. */
export function ViewTabs({
  view,
  narrow,
  naming,
  setNaming,
  onNew,
  extra
}: {
  view: View
  narrow: boolean
  /** The tab whose name is being typed. */
  naming?: string
  setNaming: (id: string | undefined) => void
  onNew: (view: Partial<View>) => void
  /** The page's own actions, at the end of the row. */
  extra?: ReactNode
}) {
  const { views = [], saveView, orderViews, counts } = useApp()
  const board = hasColumns(view) && view.layout === 'columns'
  const placed = usePlaced()
  const navigate = useNavigate()
  const [over, setOver] = useState<string>()
  const go = (id: string) => void navigate(viewPath({ id }), { replace: true })
  const nameOf = (v: View) => v.name

  const rename = (v: View, name: string) => {
    setNaming(undefined)
    if (!name || name === v.name) return
    saveView({ ...v, name })
    for (const place of placed(v)) renameAppView(place.id, name)
  }
  // Dropped on a tab, the dragged one takes its place.
  const dragProps = (v: View) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.setData(TAB_DRAG, v.id)
      e.dataTransfer.effectAllowed = 'move'
    },
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(TAB_DRAG)) return
      e.preventDefault()
      setOver(v.id)
    },
    onDragLeave: () => setOver(undefined),
    onDrop: (e: DragEvent) => {
      setOver(undefined)
      const id = e.dataTransfer.getData(TAB_DRAG)
      if (!id || id === v.id) return
      e.preventDefault()
      const ids = views.map((x) => x.id)
      const to = ids.indexOf(v.id)
      const rest = ids.filter((x) => x !== id)
      rest.splice(to, 0, id)
      orderViews(rest)
    }
  })

  return (
    <AppToolbar className="border-b-0">
      {narrow ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" className="min-w-0 text-sm">
              <span className="truncate">{nameOf(view)}</span>
              <ChevronDownIcon data-icon="inline-end" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuRadioGroup value={view.id} onValueChange={go}>
              {views.map((v) => (
                <DropdownMenuRadioItem key={v.id} value={v.id}>
                  <span className="truncate">{nameOf(v)}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <div className="scrollbar-none flex h-full min-w-0 items-center overflow-x-auto overflow-y-hidden">
          <Tabs value={view.id} onValueChange={go}>
            <TabsList variant="line" className="gap-2">
              {views.map((v) =>
                naming === v.id ? (
                  <NameInput key={v.id} name={v.name} onDone={(name) => rename(v, name)} />
                ) : (
                  <ContextMenu key={v.id}>
                    <ContextMenuTrigger asChild>
                      <span className={cn('flex h-full rounded-md', over === v.id && 'bg-muted')} onDoubleClick={() => !isDefault(v) && setNaming(v.id)} {...dragProps(v)}>
                        <TabsTrigger value={v.id}>
                          {v.adoQuery && <ListFilterIcon className="size-3.5" />}
                          {nameOf(v)}
                          {!isDefault(v) && counts[v.id] !== undefined && <span className="font-normal text-muted-foreground tabular-nums">{counts[v.id]}</span>}
                          {v.notify && <BellIcon aria-label="Notifies" className="size-3 text-muted-foreground" />}
                        </TabsTrigger>
                      </span>
                    </ContextMenuTrigger>
                    <TabMenu view={v} current={view.id === v.id} onRename={() => setNaming(v.id)} />
                  </ContextMenu>
                )
              )}
            </TabsList>
          </Tabs>
        </div>
      )}
      {!narrow && <NewViewMenu onNew={onNew} />}
      <AppToolbarSpacer />
      {extra}
      {canGroup(view) && !board && (
        <Tip label="Show hierarchy">
          <Toggle size="sm" className="w-7 px-0" aria-label="Show hierarchy" pressed={view.hierarchy} onPressedChange={(hierarchy) => saveView({ ...view, hierarchy })}>
            <ListTreeIcon />
          </Toggle>
        </Tip>
      )}
      {canGroup(view) && <GroupMenu view={view} />}
      {!board && <ColumnsMenu view={view} />}
      {hasColumns(view) && (
        <ToggleGroup type="single" size="sm" variant="outline" spacing={0} aria-label="Layout" value={view.layout} onValueChange={(v) => v && saveView({ ...view, layout: v as View['layout'] })}>
          <ToggleGroupItem value="list" aria-label="List">
            <AlignJustifyIcon />
          </ToggleGroupItem>
          <ToggleGroupItem value="columns" aria-label="Columns">
            <Columns3Icon />
          </ToggleGroupItem>
        </ToggleGroup>
      )}
    </AppToolbar>
  )
}

/**
 * Group by: the list's sections, or the board's lanes. The board's columns are the states, so there State is no lanes,
 * and picking None keeps the list's grouping by state. A list shows, or not, its rows under their parents, in whatever
 * group (the toggle beside it), so Parent is the board's only (its cards cannot nest), and picking None in the list keeps
 * the lanes by parent.
 */
function GroupMenu({ view }: { view: View }) {
  const { saveView } = useApp()
  const board = hasColumns(view) && view.layout === 'columns'
  const value: Grouping = board ? lanesOf(view.group) : sectionsOf(view.group)
  const choices = (Object.keys(GROUPS) as Grouping[]).filter((g) => g !== (board ? 'state' : 'parent'))
  // None keeps what only the other layout shows: the list's states, the board's parents.
  const kept = board ? (view.group === 'none' ? 'none' : 'state') : view.group === 'parent' && hasColumns(view) ? 'parent' : 'none'
  const pick = (g: Grouping) => saveView({ ...view, group: g === 'none' ? kept : g })
  const label = board ? 'Lanes' : 'Group by'
  const shown = GROUPS[value]
  // Grouped, the button says by what (on a narrow page too: it is short); not, it is the icon alone.
  const grouped = value !== 'none'
  return (
    <DropdownMenu>
      <Tip label={`${label}: ${shown}`}>
        <DropdownMenuTrigger asChild>
          <Button size={grouped ? 'sm' : 'icon-sm'} variant="ghost" aria-label={`${label}: ${shown}`} className="font-normal text-sm">
            <GroupIcon data-icon={grouped ? 'inline-start' : undefined} />
            {grouped && shown}
          </Button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuLabel className="text-sm">{label}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={value} onValueChange={(g) => pick(g as Grouping)}>
          {choices.map((g) => (
            <DropdownMenuRadioItem key={g} value={g}>
              {GROUPS[g]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A toolbar button's name, shown at once on hover (a `title` waits a second or more). */
const Tip = ({ label, children }: { label: string; children: ReactNode }) => (
  <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent className="text-sm">{label}</TooltipContent>
  </Tooltip>
)

const COLUMNS: Record<Column, string> = { sessions: 'Sessions', tags: 'Tags', state: 'State', assignee: 'Assigned to', changed: 'Last change', effort: 'Effort' }

/** The columns a list's rows show, in their order: the backlog ends on each work item's effort, the others on its last change. */
function ColumnsMenu({ view }: { view: View }) {
  const { saveView } = useApp()
  const offered: Column[] = ['sessions', 'tags', 'state', 'assignee', view.base === 'backlog' ? 'effort' : 'changed']
  const show = (c: Column, shown: boolean) => saveView({ ...view, hidden: shown ? view.hidden.filter((h) => h !== c) : [...view.hidden, c] })
  return (
    <DropdownMenu>
      <Tip label="Columns">
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label="Columns">
            <SlidersHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuLabel className="text-sm">Columns</DropdownMenuLabel>
        {offered.map((c) => (
          <DropdownMenuCheckboxItem key={c} checked={!view.hidden.includes(c)} onCheckedChange={(shown) => show(c, shown)} onSelect={(e) => e.preventDefault()}>
            {COLUMNS[c]}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Where Renshi shows a tab: its sidebar, its sessions. The same view, so they follow its name and its end. */
function usePlaced() {
  const places = useAppViews()
  return (view: View) => places.filter((p) => p.path.split('?')[0] === viewPath(view))
}

function TabMenu({ view, current, onRename }: { view: View; current: boolean; onRename: () => void }) {
  const { saveView, removeView } = useApp()
  const navigate = useNavigate()
  const placed = usePlaced()(view)
  const sidebar = placed.find((p) => p.place === 'sidebar')
  const notify = () => {
    saveView({ ...view, notify: !view.notify })
    toast.success(view.notify ? 'Notifications off for this view' : `New work items in ${view.name} go to Notifications`)
  }
  const remove = () => {
    if (current) void navigate('/views/mine', { replace: true })
    for (const place of placed) removeAppView(place.id)
    removeView(view)
    toast.success('View deleted')
  }
  const add = (place: 'sidebar' | 'sessions') => addAppView({ name: view.name, path: viewPath(view), place })
  return (
    <ContextMenuContent className="w-60" onCloseAutoFocus={onMenuClosed}>
      {!isDefault(view) && (
        <>
          <ContextMenuItem onSelect={onRename}>
            <PencilLineIcon />
            Rename
          </ContextMenuItem>
          <ContextMenuCheckboxItem checked={view.notify} onCheckedChange={notify}>
            <BellIcon />
            Notify me of new items
          </ContextMenuCheckboxItem>
          <ContextMenuSeparator />
        </>
      )}
      <ContextMenuItem onSelect={() => (sidebar ? removeAppView(sidebar.id) : add('sidebar'))}>
        <PanelLeftIcon />
        {sidebar ? 'Remove from sidebar' : 'Show in sidebar'}
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => add('sessions')}>
        <PanelRightIcon />
        Show in sessions…
      </ContextMenuItem>
      {!isDefault(view) && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onSelect={remove}>
            <Trash2Icon />
            Delete view
          </ContextMenuItem>
        </>
      )}
    </ContextMenuContent>
  )
}

/** A closing menu takes the focus back once more, so a name asked from one gets it when the menu is gone. */
const focusName = () => document.querySelector<HTMLInputElement>('[data-view-name]')?.select()
const onMenuClosed = (e: Event) => {
  e.preventDefault()
  focusName()
}

/** The name, typed in the tab: ↵ or a click elsewhere keeps it, Esc drops it. */
function NameInput({ name, onDone }: { name: string; onDone: (name: string) => void }) {
  useEffect(() => {
    if (!document.querySelector('[role="menu"]')) focusName()
  }, [])
  return (
    <Input
      data-view-name
      aria-label="View name"
      defaultValue={name}
      className="h-6 w-40 px-1.5"
      onBlur={(e) => onDone(e.currentTarget.value.trim())}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') e.currentTarget.value = name
        if (e.key === 'Escape' || e.key === 'Enter') e.currentTarget.blur()
      }}
    />
  )
}

function NewViewMenu({ onNew }: { onNew: (view: Partial<View>) => void }) {
  const { scope = [] } = useApp()
  const [open, setOpen] = useState(false)
  const [queries, setQueries] = useState<SavedQuery[]>([])
  useEffect(() => {
    if (open && scope.length) void attempt(() => ado.savedQueries(scope)).then((found) => found.value && setQueries(found.value))
    // Asked again each time the menu opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  const folders = [...new Set(queries.map((q) => q.folder))]
  const many = new Set(queries.map((q) => q.project)).size > 1
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label="New view" className="text-muted-foreground">
          <PlusIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-96 w-72" onCloseAutoFocus={onMenuClosed}>
        <DropdownMenuItem onSelect={() => onNew({})}>
          <PlusIcon />
          New view
        </DropdownMenuItem>
        {folders.map((folder) => (
          <Fragment key={folder}>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-sm">{folder || 'Saved queries'}</DropdownMenuLabel>
            {queries
              .filter((q) => q.folder === folder)
              .map((q) => (
                <DropdownMenuItem key={`${q.project}:${q.id}`} onSelect={() => onNew({ name: q.name, base: 'query', adoQuery: { id: q.id, project: q.project } })}>
                  <ListFilterIcon />
                  <span className="truncate">{q.name}</span>
                  {many && <span className="ml-auto truncate pl-2 text-muted-foreground">{q.project}</span>}
                </DropdownMenuItem>
              ))}
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
