import { useRef, useState, type KeyboardEvent } from 'react'
import type { Project } from '../../../../shared/core/projects'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from '@renshi/design/components/command'
import { Kbd } from '@renshi/design/components/kbd'
import { ProjectAvatar } from '@/components/ProjectAvatar'
import { ADD_PROJECT, type AddProjectKind } from '@/lib/add-project'
import { shortcutLabel } from '@/lib/shortcuts'

/** From this many projects on, a field filters them. */
const FIND_FROM = 8

/** `onOpenAutoFocus` of what holds the picker: its keys work at once, in the field or on the list. */
export function focusPicker(e: Event) {
  e.preventDefault()
  const box = e.currentTarget as HTMLElement
  const target = box.querySelector('input') ?? box.querySelector<HTMLElement>('[cmdk-root]')
  target?.focus()
}

/**
 * "Start session in": the projects, the likely one first and highlighted, so Enter starts there; with none, the ways to
 * add one. `marked`: the projects holding an unsent message, which read "Draft". Typing goes to the project starting with those letters, or filters a long list.
 */
export function StartSessionPicker({
  title = 'Start session in',
  projects,
  marked,
  onPick
}: {
  title?: string
  projects: Project[]
  marked?: (path: string) => boolean
  onPick: (choice: Project | AddProjectKind) => void
}) {
  const [highlighted, setHighlighted] = useState(projects[0]?.path ?? ADD_PROJECT[0].kind)
  const typed = useRef({ text: '', at: 0 })
  const find = projects.length >= FIND_FROM

  const typeAhead = (e: KeyboardEvent) => {
    if (find || e.key.length !== 1 || e.metaKey || e.ctrlKey || e.altKey) return
    const text = (e.timeStamp - typed.current.at < 1000 ? typed.current.text : '') + e.key.toLowerCase()
    typed.current = { text, at: e.timeStamp }
    const project = projects.find((p) => p.name.toLowerCase().startsWith(text))
    if (project) setHighlighted(project.path)
  }
  // Beside a "Draft" mark the key takes its place; elsewhere its room is kept, so the name does not move.
  const enter = (instead = false) => (
    <CommandShortcut className={instead ? 'hidden group-data-selected/command-item:inline' : 'invisible group-data-selected/command-item:visible'}>
      <Kbd>{shortcutLabel('enter')}</Kbd>
    </CommandShortcut>
  )
  return (
    <Command
      label={title}
      value={highlighted}
      onValueChange={setHighlighted}
      onKeyDown={typeAhead}
      className="outline-none"
      filter={(_path, search, names) => (names?.some((n) => n.toLowerCase().includes(search.trim().toLowerCase())) ? 1 : 0)}
    >
      {find && <CommandInput aria-label="Find project" placeholder="Find project" />}
      <CommandList>
        <CommandEmpty>No project found</CommandEmpty>
        <CommandGroup heading={title}>
          {projects.map((project) => {
            const draft = marked?.(project.path)
            const sameName = projects.some((p) => p !== project && p.name === project.name)
            return (
              <CommandItem key={project.path} value={project.path} keywords={[project.name]} onSelect={() => onPick(project)}>
                <ProjectAvatar path={project.path} size="md" />
                <span className="truncate">{project.name}</span>
                {sameName && <span className="truncate text-xs text-muted-foreground">{project.path.split(/[\\/]/).at(-2)}</span>}
                {draft && <span className="ml-auto shrink-0 text-xs text-muted-foreground group-data-selected/command-item:sr-only">Draft</span>}
                {enter(draft)}
              </CommandItem>
            )
          })}
          {!projects.length &&
            ADD_PROJECT.map(({ kind, label, icon: Icon }) => (
              <CommandItem key={kind} value={kind} onSelect={() => onPick(kind)}>
                <Icon className="text-muted-foreground" />
                {label}
                {enter()}
              </CommandItem>
            ))}
        </CommandGroup>
      </CommandList>
    </Command>
  )
}
