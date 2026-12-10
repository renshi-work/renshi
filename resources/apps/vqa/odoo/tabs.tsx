import { useEffect, useState, type DragEvent } from 'react'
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
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Input,
  Tabs,
  TabsList,
  TabsTrigger,
  toast,
  ToggleGroup,
  ToggleGroupItem
} from '@renshi/ui'
import { addAppView, removeAppView, renameAppView, useAppViews } from '@renshi/app'
import { AlignJustifyIcon, BellIcon, ChevronDownIcon, Columns3Icon, PanelLeftIcon, PanelRightIcon, PencilLineIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { hasColumns, isDefault } from './listing'
import { useOdoo } from './shared'
import type { View } from './types'

const TAB_DRAG = 'application/x-odoo-tab'
export const viewPath = (view: { id: string }) => `/views/${view.id}`

/** The app's views: the four defaults, then the user's own; the list / columns switch and New task at the right. */
export function ViewTabs({
  view,
  layout,
  narrow,
  naming,
  setNaming,
  onNew,
  onLayout,
  onNewTask
}: {
  view: View
  /** The layout on screen. */
  layout: View['layout']
  narrow: boolean
  /** The tab whose name is being typed. */
  naming?: string
  setNaming: (id: string | undefined) => void
  onNew: (view: Partial<View>) => void
  onLayout: (layout: View['layout']) => void
  onNewTask: () => void
}) {
  const { views = [], saveView, orderViews, counts } = useOdoo()
  const placed = usePlaced()
  const navigate = useNavigate()
  const [over, setOver] = useState<string>()
  const go = (id: string) => void navigate(viewPath({ id }), { replace: true })

  const rename = (v: View, name: string) => {
    setNaming(undefined)
    if (!name || name === v.name) return
    saveView({ ...v, name })
    for (const place of placed(v)) void renameAppView(place.id, name)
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
    <AppToolbar>
      {narrow ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" className="min-w-0">
              <span className="truncate">{view.name}</span>
              <ChevronDownIcon data-icon="inline-end" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuRadioGroup value={view.id} onValueChange={go}>
              {views.map((v) => (
                <DropdownMenuRadioItem key={v.id} value={v.id}>
                  <span className="truncate">{v.name}</span>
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
                          {v.name}
                          {!isDefault(v) && counts[v.id] !== undefined && <span className="text-xs font-normal text-muted-foreground tabular-nums">{counts[v.id]}</span>}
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
      {!narrow && (
        <Button size="icon-sm" variant="ghost" aria-label="New view" className="text-muted-foreground" onClick={() => onNew({})}>
          <PlusIcon />
        </Button>
      )}
      <AppToolbarSpacer />
      {hasColumns(view) && (
        <ToggleGroup type="single" size="sm" variant="outline" spacing={0} aria-label="Layout" value={layout} onValueChange={(v) => v && onLayout(v as View['layout'])}>
          <ToggleGroupItem value="list" aria-label="List">
            <AlignJustifyIcon />
          </ToggleGroupItem>
          <ToggleGroupItem value="columns" aria-label="Columns">
            <Columns3Icon />
          </ToggleGroupItem>
        </ToggleGroup>
      )}
      <Button size={narrow ? 'icon-sm' : 'sm'} variant="outline" aria-label={narrow ? 'New task' : undefined} onClick={onNewTask}>
        <PlusIcon data-icon={narrow ? undefined : 'inline-start'} />
        {!narrow && 'New task'}
      </Button>
    </AppToolbar>
  )
}

/** Where Renshi shows a tab: its sidebar, its sessions. The same view, so they follow its name and its end. */
function usePlaced() {
  const places = useAppViews()
  return (view: View) => places.filter((p) => p.path.split('?')[0] === viewPath(view))
}

function TabMenu({ view, current, onRename }: { view: View; current: boolean; onRename: () => void }) {
  const { saveView, removeView } = useOdoo()
  const navigate = useNavigate()
  const placed = usePlaced()(view)
  const sidebar = placed.find((p) => p.place === 'sidebar')
  const notify = () => {
    saveView({ ...view, notify: !view.notify })
    toast.success(view.notify ? 'Notifications off for this view' : `New tasks in ${view.name} go to Notifications`)
  }
  const remove = () => {
    if (current) void navigate('/views/mine', { replace: true })
    for (const place of placed) void removeAppView(place.id)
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
            Notify me of new tasks
          </ContextMenuCheckboxItem>
          <ContextMenuSeparator />
        </>
      )}
      <ContextMenuItem onSelect={() => (sidebar ? void removeAppView(sidebar.id) : add('sidebar'))}>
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
