import { useEffect, useState, type DragEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import {
  AppToolbar,
  AppToolbarSpacer,
  cn,
  Command,
  CommandInput,
  CommandItem,
  CommandList,
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Skeleton,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  toast,
  Toggle,
  ToggleGroup,
  Tooltip,
  TooltipTrigger
} from '@renshi/ui'
import { addAppView, removeAppView, renameAppView, useAppViews, useRefresh } from '@renshi/app'
import {
  AlignJustifyIcon,
  ArrowDownWideNarrowIcon,
  ArrowUpNarrowWideIcon,
  BellIcon,
  ChevronDownIcon,
  CircleUserIcon,
  Columns3Icon,
  IterationCwIcon,
  LayersIcon,
  ListFilterIcon,
  ListOrderedIcon,
  Maximize2Icon,
  PanelLeftIcon,
  PanelRightIcon,
  PencilLineIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  Trash2Icon
} from 'lucide-react'
import { ado } from './data'
import { ToolbarSearch } from './toolbar-search'
import { canGroup, GROUPS, hasColumns, lanesOf, nameTaken, queryKey, sectionsOf, SORTS, stateColumn, viewPath } from './listing'
import { OTHER_CLICK, useOpenIn, type OpenIn } from './panel'
import { MoreRow, SearchEmpty, StateMark } from './parts'
import { useLoaded } from './states'
import { useListSearch } from './list-search'
import { useApp } from './shared'
import type { CardField, Column, Grouping, SavedQuery, SortBy, View } from './types'
import { Button, CommandGroup, ToggleGroupItem, TooltipContent } from './ui'

const TAB_DRAG = 'application/x-ado-tab'

/** The app's views, every one the user's. */
export function ViewTabs({
  view,
  narrow,
  naming,
  setNaming,
  onNew,
  editing,
  onEdit,
  onCancelEdit,
  extra
}: {
  view: View
  narrow: boolean
  /** The tab whose name is being typed. */
  naming?: string
  setNaming: (id: string | undefined) => void
  onNew: (view: Partial<View>) => void
  /** Whether the view's filters show, to change them (the filters' bar). */
  editing: boolean
  /** Shows a view's filters to change them. */
  onEdit: (view: View) => void
  onCancelEdit: () => void
  /** The page's own actions, at the end of the row. */
  extra?: ReactNode
}) {
  const { views = [], saveView, orderViews, counts } = useApp()
  const placed = usePlaced()
  const navigate = useNavigate()
  const [over, setOver] = useState<string>()
  const go = (id: string) => {
    const to = views.find((v) => v.id === id)
    if (to) void navigate(viewPath(to), { replace: true })
  }
  const nameOf = (v: View) => v.name

  // The name is the path: the page (ViewPage follows), and the sidebar's and sessions' rows of it, move with it.
  const rename = (v: View, name: string) => {
    setNaming(undefined)
    if (!name || name === v.name) return
    const other = views.find((x) => x.id !== v.id && nameTaken([x], name))
    if (other) return void toast.error(`A view is already named ${other.name}`)
    const renamed = { ...v, name }
    saveView(renamed)
    for (const place of placed(v)) void renameAppView(place.id, name, viewPath(renamed) + place.path.slice(place.path.split('?')[0].length))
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
            <Button size="sm" variant="outline" className="min-w-0">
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
                      <span className={cn('flex h-full rounded-md', over === v.id && 'bg-muted')} onDoubleClick={() => setNaming(v.id)} {...dragProps(v)}>
                        <TabsTrigger value={v.id}>
                          {v.adoQuery && <ListFilterIcon className="size-3.5" />}
                          {nameOf(v)}
                          {counts[v.id] !== undefined && <span className="font-normal text-muted-foreground tabular-nums">{counts[v.id]}</span>}
                          {v.notify && <BellIcon aria-label="Notifies" className="size-3 text-muted-foreground" />}
                        </TabsTrigger>
                      </span>
                    </ContextMenuTrigger>
                    <TabMenu view={v} current={view.id === v.id} onRename={() => setNaming(v.id)} onEdit={() => onEdit(v)} />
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
      <DisplayMenu view={view} />
      <EditViewButton view={view} editing={editing} onEdit={() => onEdit(view)} onCancel={onCancelEdit} />
      <ToolbarSearch />
    </AppToolbar>
  )
}

const COLUMNS: Record<Column, string> = { priority: 'Priority', severity: 'Severity', sessions: 'Sessions', tags: 'Tags', state: 'State', assignee: 'Assigned to', changed: 'Last change', effort: 'Effort' }
/** A card's fields, in the order the popover offers them. */
const CARD_FIELDS: Record<CardField, string> = { priority: 'Priority', severity: 'Severity', effort: 'Effort', assignee: 'Assigned to', tags: 'Tags', state: 'State', sessions: 'Sessions', changed: 'Last change' }

/**
 * How the view shows its work items, saved with it and set once: one button, so the toolbar keeps its actions.
 * - Layout: a list or a board (the backlog is a list, in its order).
 * - Group by: the list's sections, or the board's lanes. The board's columns are the states, so there State is no lanes,
 *   and picking None keeps the list's grouping by state. A list shows, or not, its rows under their parents, in whatever
 *   group (Show hierarchy), so Parent is the board's only (its cards cannot nest), and picking None in the list keeps
 *   the lanes by parent.
 * - Columns: what a list's rows show, in their order: the backlog ends on each work item's effort, the others on its last
 *   change. A board's: its states, each shown or not (asked when the popover opens).
 * - A board's Sort by (the cards' order in each column, each choice first going its own way, the button beside it
 *   turning it round) and Fields (what its cards show besides type, id and title), apart from the list's columns.
 */
function DisplayMenu({ view }: { view: View }) {
  const { saveView, scope } = useApp()
  const [open, setOpen] = useState(false)
  const board = hasColumns(view) && view.layout === 'columns'
  const group: Grouping = board ? lanesOf(view.group) : sectionsOf(view.group)
  const groups = (Object.keys(GROUPS) as Grouping[]).filter((g) => g !== (board ? 'state' : 'parent'))
  // None keeps what only the other layout shows: the list's states, the board's parents.
  const kept = board ? (view.group === 'none' ? 'none' : 'state') : view.group === 'parent' && hasColumns(view) ? 'parent' : 'none'
  const offered: Column[] = ['priority', 'severity', 'sessions', 'tags', 'state', 'assignee', view.base === 'backlog' ? 'effort' : 'changed']
  // The columns not offered here (the other base's last one) keep whatever they were.
  const showColumns = (shown: string[]) => saveView({ ...view, hidden: [...view.hidden.filter((h) => !(offered as string[]).includes(h)), ...offered.filter((c) => !shown.includes(c))] })
  const fields = Object.keys(CARD_FIELDS) as CardField[]
  const showFields = (shown: string[]) => saveView({ ...view, hidden: [...view.hidden.filter((h) => !h.startsWith('card:')), ...fields.filter((f) => !shown.includes(f)).map((f) => `card:${f}` as const)] })
  const states = useLoaded(() => ado.boardStates(view, scope!), `${queryKey(view)}:${JSON.stringify(scope)}`, open && board && !!scope)
  // The states of types the view no longer shows keep whatever they were.
  const showStates = (shown: string[]) => {
    const all = (states?.value ?? []).map((s) => stateColumn(s.name))
    saveView({ ...view, hidden: [...view.hidden.filter((h) => !(all as string[]).includes(h)), ...all.filter((c) => !shown.includes(c))] })
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tip label="Display">
        <PopoverTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label="Display">
            <SlidersHorizontalIcon />
          </Button>
        </PopoverTrigger>
      </Tip>
      <PopoverContent align="end" className="w-72">
        <FieldGroup className="gap-3">
          {hasColumns(view) && (
            <Field orientation="horizontal" className="justify-between">
              <FieldLabel>Layout</FieldLabel>
              <ToggleGroup type="single" size="sm" variant="outline" spacing={0} aria-label="Layout" value={view.layout} onValueChange={(v) => v && saveView({ ...view, layout: v as View['layout'] })}>
                <ToggleGroupItem value="list">
                  <AlignJustifyIcon />
                  List
                </ToggleGroupItem>
                <ToggleGroupItem value="columns">
                  <Columns3Icon />
                  Board
                </ToggleGroupItem>
              </ToggleGroup>
            </Field>
          )}
          {canGroup(view) && (
            <Field orientation="horizontal" className="justify-between">
              <FieldLabel htmlFor="ado-display-group">{board ? 'Lanes' : 'Group by'}</FieldLabel>
              {/* A menu, not a Select: Radix closes a Select when the window resizes, and Renshi resizes the app's frame as the list opens. */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button id="ado-display-group" size="sm" variant="outline" className="w-36 justify-between font-normal">
                    {GROUPS[group]}
                    <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-36">
                  <DropdownMenuRadioGroup value={group} onValueChange={(g) => saveView({ ...view, group: g === 'none' ? kept : (g as Grouping) })}>
                    {groups.map((g) => (
                      <DropdownMenuRadioItem key={g} value={g}>
                        {GROUPS[g]}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </Field>
          )}
          {canGroup(view) && !board && (
            <Field orientation="horizontal" className="justify-between">
              <FieldLabel htmlFor="ado-display-hierarchy">Show hierarchy</FieldLabel>
              <Switch id="ado-display-hierarchy" checked={view.hierarchy} onCheckedChange={(hierarchy) => saveView({ ...view, hierarchy })} />
            </Field>
          )}
          {board && (
            <Field orientation="horizontal" className="justify-between">
              <FieldLabel htmlFor="ado-display-sort">Sort by</FieldLabel>
              <div className="flex gap-1">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button id="ado-display-sort" size="sm" variant="outline" className="w-32 justify-between font-normal">
                      {SORTS[view.sort.by].name}
                      <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-36">
                    <DropdownMenuRadioGroup value={view.sort.by} onValueChange={(by) => saveView({ ...view, sort: { by: by as SortBy, desc: SORTS[by as SortBy].desc } })}>
                      {(Object.keys(SORTS) as SortBy[]).map((by) => (
                        <DropdownMenuRadioItem key={by} value={by}>
                          {SORTS[by].name}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
                <Tip label={view.sort.desc ? 'Descending' : 'Ascending'}>
                  <Button size="icon-sm" variant="outline" aria-label={view.sort.desc ? 'Descending' : 'Ascending'} onClick={() => saveView({ ...view, sort: { ...view.sort, desc: !view.sort.desc } })}>
                    {view.sort.desc ? <ArrowDownWideNarrowIcon /> : <ArrowUpNarrowWideIcon />}
                  </Button>
                </Tip>
              </div>
            </Field>
          )}
          {board && (
            <Field>
              <FieldLabel>Columns</FieldLabel>
              {!states ? (
                <Skeleton className="h-7 w-full" />
              ) : states.error ? (
                <p className="text-sm text-destructive">{states.error.message}</p>
              ) : (
                <ToggleGroup
                  type="multiple"
                  size="sm"
                  variant="outline"
                  spacing={1}
                  className="flex-wrap"
                  aria-label="Columns"
                  value={states.value.map((s) => stateColumn(s.name)).filter((c) => !view.hidden.includes(c))}
                  onValueChange={showStates}
                >
                  {states.value.map((s) => (
                    <ToggleGroupItem key={s.name} value={stateColumn(s.name)}>
                      <StateMark state={s} />
                      {s.name}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              )}
            </Field>
          )}
          {board && (
            <Field>
              <FieldLabel>Fields</FieldLabel>
              <ToggleGroup type="multiple" size="sm" variant="outline" spacing={1} className="flex-wrap" aria-label="Fields" value={fields.filter((f) => !view.hidden.includes(`card:${f}`))} onValueChange={showFields}>
                {fields.map((f) => (
                  <ToggleGroupItem key={f} value={f}>
                    {CARD_FIELDS[f]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
          )}
          {!board && (
            <Field>
              <FieldLabel>Columns</FieldLabel>
              <ToggleGroup type="multiple" size="sm" variant="outline" spacing={1} className="flex-wrap" aria-label="Columns" value={offered.filter((c) => !view.hidden.includes(c))} onValueChange={showColumns}>
                {offered.map((c) => (
                  <ToggleGroupItem key={c} value={c}>
                    {COLUMNS[c]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
          )}
          <FieldSeparator />
          <OpenInField />
        </FieldGroup>
      </PopoverContent>
    </Popover>
  )
}

/** How a click opens a work item, for every view: the side panel or its page. */
function OpenInField() {
  const [openIn, setOpenIn] = useOpenIn()
  return (
    <Field>
      <div className="flex items-center justify-between gap-2">
        <FieldLabel>Open in</FieldLabel>
        <ToggleGroup type="single" size="sm" variant="outline" spacing={0} aria-label="Open work items in" value={openIn} onValueChange={(v) => v && setOpenIn(v as OpenIn)}>
          <ToggleGroupItem value="panel">
            <PanelRightIcon />
            Side panel
          </ToggleGroupItem>
          <ToggleGroupItem value="page">
            <Maximize2Icon />
            Full page
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      <FieldDescription>{OTHER_CLICK} opens a work item the other way.</FieldDescription>
    </Field>
  )
}

/** The view's own filters, out of sight until it is edited: pressed, the filters' bar shows them; pressed again, Cancel. Their count beside the icon. */
function EditViewButton({ view, editing, onEdit, onCancel }: { view: View; editing: boolean; onEdit: () => void; onCancel: () => void }) {
  const count = Object.values(view.filters).filter((v) => v?.length).length
  const label = editing ? 'Cancel editing' : count ? `Edit view · ${count} filter${count === 1 ? '' : 's'}` : 'Edit view'
  return (
    <Tip label={label}>
      <Toggle size="sm" className={count ? 'px-1.5 font-normal' : 'w-7 px-0'} aria-label={label} pressed={editing} onPressedChange={(on) => (on ? onEdit() : onCancel())}>
        <ListFilterIcon />
        {count > 0 && <span className="text-muted-foreground tabular-nums">{count}</span>}
      </Toggle>
    </Tip>
  )
}

/** A toolbar button's name, shown at once on hover (a `title` waits a second or more). */
export const Tip = ({ label, children }: { label: string; children: ReactNode }) => (
  <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
)

/** Where Renshi shows a tab: its sidebar, its sessions (by its path, or its id before paths were names). The same view, so they follow its name and its end. */
function usePlaced() {
  const places = useAppViews()
  return (view: View) => places.filter((p) => [viewPath(view), `/views/${view.id}`].includes(p.path.split('?')[0]))
}

function TabMenu({ view, current, onRename, onEdit }: { view: View; current: boolean; onRename: () => void; onEdit: () => void }) {
  const { views = [], saveView, removeView } = useApp()
  const navigate = useNavigate()
  const placed = usePlaced()(view)
  const sidebar = placed.find((p) => p.place === 'sidebar')
  const notify = () => {
    saveView({ ...view, notify: !view.notify })
  }
  const remove = () => {
    const next = views.find((v) => v.id !== view.id)
    if (current) void navigate(next ? viewPath(next) : '/', { replace: true })
    for (const place of placed) removeAppView(place.id)
    removeView(view)
  }
  const add = (place: 'sidebar' | 'sessions') => addAppView({ name: view.name, path: viewPath(view), place })
  return (
    <ContextMenuContent className="w-60" onCloseAutoFocus={onMenuClosed}>
      <ContextMenuItem onSelect={onRename}>
        <PencilLineIcon />
        Rename
      </ContextMenuItem>
      <ContextMenuItem onSelect={onEdit}>
        <ListFilterIcon />
        Edit view
      </ContextMenuItem>
      <ContextMenuCheckboxItem checked={view.notify} onCheckedChange={notify}>
        <BellIcon />
        Notify me of new items
      </ContextMenuCheckboxItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => (sidebar ? removeAppView(sidebar.id) : add('sidebar'))}>
        <PanelLeftIcon />
        {sidebar ? 'Remove from sidebar' : 'Show in sidebar'}
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => add('sessions')}>
        <PanelRightIcon />
        Show in sessions…
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem variant="destructive" onSelect={remove}>
        <Trash2Icon />
        Delete view
      </ContextMenuItem>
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

/** Views every team needs, made of filters like any (the backlog aside: the team's order is no filter). */
const KINDS: { name: string; icon: ReactNode; view: Partial<View> }[] = [
  { name: 'Assigned to me', icon: <CircleUserIcon />, view: { filters: { assignee: ['me'], state: ['@open'] } } },
  { name: 'Current sprint', icon: <IterationCwIcon />, view: { filters: { iteration: ['@current'] }, layout: 'columns' } },
  { name: 'Backlog', icon: <ListOrderedIcon />, view: { base: 'backlog' } },
  { name: 'All work items', icon: <LayersIcon />, view: { group: 'none' } }
]
/** What a view lists that no filter says, shown while it is edited: the backlog, or the saved query it runs. */
export const sourceOf = (view: View, queryName?: string) => (view.base === 'query' ? (queryName ?? 'Saved query') : view.base === 'backlog' ? 'Backlog' : undefined)

/**
 * New view: from scratch (every work item, its filters picked next), from a template, or from a saved query, searched in
 * Azure DevOps as the user types (the first ones until then, every one after Load all). `children`: its button, the +
 * of the tabs' row by default.
 */
export function NewViewMenu({ onNew, children }: { onNew: (view: Partial<View>) => void; children?: ReactNode }) {
  const { scope = [] } = useApp()
  const refresh = useRefresh()
  const [open, setOpen] = useState(false)
  const { found, error, search } = useListSearch(JSON.stringify(['saved-queries', scope, refresh]), (ask) => ado.savedQueries(scope, ask), { lazy: true })
  const queries = found?.items ?? []
  const typed = search.text.trim().toLowerCase()
  const kinds = KINDS.filter((k) => k.name.toLowerCase().includes(typed))
  const folders = [...new Set(queries.map((q) => q.folder))]
  const many = new Set(queries.map((q) => q.project)).size > 1
  const pick = (view: Partial<View>) => {
    setOpen(false)
    search.setText('')
    onNew(view)
  }
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) search.open()
        else search.setText('')
      }}
    >
      <PopoverTrigger asChild>
        {children ?? (
          <Button size="icon-sm" variant="ghost" aria-label="New view" className="text-muted-foreground">
            <PlusIcon />
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0" onCloseAutoFocus={onMenuClosed}>
        <Command shouldFilter={false}>
          <CommandInput placeholder="Search saved queries" value={search.text} onValueChange={search.setText} />
          <CommandList className="max-h-96">
            {!typed && (
              <CommandGroup>
                <CommandItem value="@scratch" onSelect={() => pick({})}>
                  <PlusIcon />
                  Start from scratch
                </CommandItem>
              </CommandGroup>
            )}
            {!!kinds.length && (
              <CommandGroup heading="Start from template">
                {kinds.map((k) => (
                  <CommandItem key={k.name} value={`@${k.name}`} onSelect={() => pick({ name: k.name, ...k.view })}>
                    {k.icon}
                    {k.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {folders.map((folder) => (
              <CommandGroup key={folder} heading={folder || 'Saved queries'}>
                {queries
                  .filter((q) => q.folder === folder)
                  .map((q) => (
                    <Tooltip key={`${q.project}:${q.id}`}>
                      <TooltipTrigger asChild>
                        <CommandItem value={`${q.project}:${q.id}`} onSelect={() => pick({ name: q.name, base: 'query', adoQuery: { id: q.id, project: q.project } })}>
                          <ListFilterIcon />
                          <span className="max-w-1/2 shrink-0 truncate">{q.name}</span>
                          <QueryPlace query={q} project={many} />
                        </CommandItem>
                      </TooltipTrigger>
                      <TooltipContent side="right" className="max-w-96">
                        {[many && q.project, q.folder, q.place, q.name].filter(Boolean).join(' / ')}
                      </TooltipContent>
                    </Tooltip>
                  ))}
              </CommandGroup>
            ))}
            <CommandGroup>
              <SearchEmpty search={search} error={error} count={queries.length} />
              <MoreRow search={search} count={queries.length} />
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

/**
 * Where a saved query is, which tells apart those of one name: its last two folders ("…" before them when there are
 * more), the last one whole, and its project among several. The whole path shows on hover.
 */
function QueryPlace({ query, project }: { query: SavedQuery; project: boolean }) {
  const folders = query.place?.split(' / ') ?? []
  const last = folders.at(-1)
  const before = [...(folders.length > 2 ? ['…'] : []), ...folders.slice(-2, -1)]
  if (!last && !project) return null
  return (
    <span className="ml-auto flex min-w-0 justify-end pl-2 text-muted-foreground">
      {!!before.length && <span className="truncate">{before.join(' / ')}&nbsp;/&nbsp;</span>}
      {last && <span className="max-w-full shrink-0 truncate">{last}</span>}
      {project && <span className="shrink-0">{last ? ` · ${query.project}` : query.project}</span>}
    </span>
  )
}

