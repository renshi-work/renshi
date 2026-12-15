import { useState, type ReactNode } from 'react'
import { FolderIcon, FolderPlusIcon, PinIcon, PinOffIcon, SettingsIcon } from 'lucide-react'
import type { Project } from '../../../shared/core/projects'
import type { SessionMeta } from '../../../shared/core/sessions'
import { isNoProject, NO_PROJECT, NO_PROJECT_NAME } from '../../../shared/core/no-project'
import { Button } from '@renshi/design/components/button'
import { Command, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@renshi/design/components/command'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renshi/design/components/context-menu'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { ProjectAvatar } from '@/components/ProjectAvatar'
import { NoProjectMark } from '@/components/NoProjectMark'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { ADD_PROJECT, type AddProjectKind } from '@/lib/add-project'
import { cn } from '@/lib/utils'
import { ProjectMenuItems, type ProjectAction } from '@/sidebar/ProjectMenuItems'
import { projectMenuOrder, projectsNeedingYou, showsNoProject } from '@/sidebar/project-menu'

/**
 * The project chip next to the sidebar's search field: which project the list shows (`value`, a `Project.path`,
 * `NO_PROJECT`, or null for All projects). Its menu: a search line, All projects and the projects (pinned first, then
 * most recently used), then "No project" while a session is there, in one list that scrolls, and the ways to add a project in a footer that does not, shown while searching too.
 * Enter right after opening keeps the current choice. Hovering a project offers its settings and the pin; a right-click
 * gives the project menu. `attention`: a dot, a session of another project needs you. `wide`: the menu opens
 * under the chip's positioned parent (the sidebar's top line) and takes its width, else under the chip.
 */
export function ProjectChip({
  projects,
  sessions,
  value,
  onChange,
  onAddProject,
  onProjectAction,
  onProjectSettings,
  attention,
  wide
}: {
  projects: Project[]
  sessions: SessionMeta[]
  value: string | null
  onChange: (path: string | null) => void
  onAddProject: (kind: AddProjectKind) => void
  onProjectAction: (action: ProjectAction, path: string) => void
  onProjectSettings: (path: string) => void
  attention?: boolean
  wide?: boolean
}) {
  const settings = useSettings()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const noProject = isNoProject(value)
  const current = value ? projects.find((p) => p.path === value) : undefined
  const listed = projectMenuOrder(projects, sessions, settings.projects, query)
  const withNoProject = showsNoProject(sessions, query)
  const waiting = projectsNeedingYou(sessions)
  const label = noProject ? NO_PROJECT_NAME : current?.name

  const show = (next: boolean) => {
    setOpen(next)
    if (!next) setQuery('')
  }
  /** Closes the menu first, so what the action opens (a dialog, Settings) gets the focus. */
  const then = (run: () => void) => () => {
    show(false)
    run()
  }

  return (
    <Popover open={open} onOpenChange={show}>
      {/* A real element over the positioned parent, mounted again on each opening (`key`), so it is the last anchor Radix
          records: adding a custom anchor re-mounts the trigger, and under StrictMode (`pnpm dev`) the old, detached
          trigger could stay the anchor, measured 0 × 0: the menu opened invisible at the window's corner. */}
      {wide && <PopoverAnchor key={String(open)} aria-hidden className="pointer-events-none absolute inset-0" />}
      <PopoverTrigger asChild>
        <Button variant="sidebar" size="icon-sm" className="relative" title={label ?? 'All projects'} aria-label={label ? `Project: ${label}` : 'All projects'}>
          {noProject ? <NoProjectMark size="md" /> : current ? <ProjectAvatar path={current.path} size="md" /> : projects.length ? <FolderIcon /> : <FolderPlusIcon />}
          {attention && <span aria-hidden className="absolute top-0.5 right-0.5 size-2 rounded-full bg-warning ring-2 ring-sidebar" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className={cn('gap-0 p-0', wide ? 'w-(--radix-popover-trigger-width)' : 'w-64')}>
        <Command shouldFilter={false} loop defaultValue={value ?? 'all'} className="p-0">
          <CommandInput variant="plain" autoFocus placeholder="Search projects…" value={query} onValueChange={setQuery} />
          {/* The footer sits inside the list (cmdk's arrow keys only reach items there), after the part that scrolls. */}
          <CommandList className="max-h-none overflow-visible">
            <div className="scrollbar-none max-h-72 scroll-py-1 overflow-y-auto p-1">
              {/* Not cmdk's Empty: the footer's items always count as results. */}
              {query.trim() && listed.length === 0 && !withNoProject && <p className="py-6 text-center text-sm text-muted-foreground">No project matches</p>}
              <CommandGroup className="p-0">
                {!query.trim() && (
                  <CommandItem value="all" data-checked={value === null} onSelect={then(() => onChange(null))}>
                    <Slot>
                      <FolderIcon />
                    </Slot>
                    <span className="min-w-0 flex-1 truncate">All projects</span>
                  </CommandItem>
                )}
                {listed.map((p) => {
                  const pinned = !!settings.projects[p.path]?.pinned
                  return (
                    <ContextMenu key={p.path}>
                      <ContextMenuTrigger asChild>
                        <CommandItem value={p.path} title={p.path} data-checked={value === p.path} onSelect={then(() => onChange(p.path))}>
                          <ProjectAvatar path={p.path} size="md" />
                          <span className="min-w-0 flex-1 truncate">{p.name}</span>
                          {waiting.has(p.path) && <span aria-label="Needs you" className="size-2 shrink-0 rounded-full bg-warning" />}
                          {pinned && <PinIcon aria-label="Pinned" className="size-3.5 shrink-0 text-muted-foreground group-data-selected/command-item:hidden" />}
                          {/* Shown on the row under the pointer or the arrow keys (cmdk marks both as selected). */}
                          <span className="hidden items-center group-data-selected/command-item:flex">
                            <RowButton title="Project settings" onClick={then(() => onProjectSettings(p.path))}>
                              <SettingsIcon />
                            </RowButton>
                            <RowButton title={pinned ? 'Unpin' : 'Pin to the top'} onClick={() => saveSettings({ type: 'project.pin', project: p.path, pinned: !pinned })}>
                              {pinned ? <PinOffIcon /> : <PinIcon />}
                            </RowButton>
                          </span>
                        </CommandItem>
                      </ContextMenuTrigger>
                      <ContextMenuContent className="w-52">
                        <ProjectMenuItems path={p.path} menu="context" onAction={(action, path) => {
                            show(false)
                            onProjectAction(action, path)
                          }} />
                      </ContextMenuContent>
                    </ContextMenu>
                  )
                })}
                {/* A place, not a project: no settings, pin or project menu. */}
                {withNoProject && (
                  <CommandItem value={NO_PROJECT} data-checked={noProject} onSelect={then(() => onChange(NO_PROJECT))}>
                    <NoProjectMark size="md" />
                    <span className="min-w-0 flex-1 truncate">{NO_PROJECT_NAME}</span>
                    {waiting.has(NO_PROJECT) && <span aria-label="Needs you" className="size-2 shrink-0 rounded-full bg-warning" />}
                  </CommandItem>
                )}
              </CommandGroup>
            </div>
            <CommandSeparator alwaysRender className="mx-0" />
            <CommandGroup className="p-1">
              {/* No shortcut printed: the sidebar shows none (they live in the menus and the palette). */}
              {ADD_PROJECT.map(({ kind, label, icon: Icon }) => (
                <CommandItem key={kind} value={`add:${kind}`} onSelect={then(() => onAddProject(kind))}>
                  <Slot className="text-muted-foreground group-data-selected/command-item:text-foreground">
                    <Icon />
                  </Slot>
                  {label}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

/** The 20 px slot a menu row's icon sits in, the avatars' size, so every label starts on one edge. */
function Slot({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cn('flex size-5 shrink-0 items-center justify-center', className)}>{children}</span>
}

/** A small icon button inside a menu row; its click does not pick the row. */
function RowButton({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      title={title}
      aria-label={title}
      className="text-muted-foreground hover:text-foreground"
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
    >
      {children}
    </Button>
  )
}
