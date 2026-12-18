import { useState, type ReactNode } from 'react'
import { ChevronDownIcon, LayersIcon } from 'lucide-react'
import type { Project, ProjectEnvironment } from '../../../../shared/core/projects'
import type { SessionMeta, SessionPlaceChange } from '../../../../shared/core/sessions'
import { isNoProject } from '../../../../shared/core/no-project'
import { Button } from '@renshi/design/components/button'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { Spinner } from '@renshi/design/components/spinner'
import { EnvironmentMenu } from '@/chat/composer/EnvironmentMenu'
import { PlaceIcon, PlaceMenu } from '@/chat/composer/PlaceMenu'
import { currentChoice, placeLabel, sameChoice } from '@/chat/composer/place-menu'
import { ProjectAvatar } from '@/components/ProjectAvatar'
import { useProjectBranches } from '@/chat/composer/use-project-branches'
import { focusPicker, StartSessionPicker } from '../../../../features/apps/renderer'
import { TracedMark } from '../../../../features/tracing/renderer'
import { hasUnsent } from '@/sessions/unsent'
import { ignore } from '@/lib/report'

/** What an unsent session needs to offer its environment and branch. */
export interface SessionPlace {
  environments: ProjectEnvironment[]
  /** A git project: the branch choice is offered. */
  git: boolean
  /** Resolves once changed (in place, or the session made again) or refused. */
  onChange: (change: SessionPlaceChange) => Promise<void>
  /** Opens the project's settings at its environments. */
  onEditEnvironments: () => void
  /** A draft's project, while there are others to choose. */
  project?: {
    /** The current one first. */
    projects: Project[]
    /** Resolves once changed or refused; `beforeMove` runs when the message goes to that project. */
    onChange: (project: Project, beforeMove: () => void) => Promise<void>
  }
}

/** Which picker's change is under way; the chat holds its message until it ends. */
export type SessionPlacePending = 'project' | 'environment' | 'folder' | null

/** What the chat showing the line gives its pickers: its own running state and the change it holds Send for. */
export interface PlacePicking {
  disabled: boolean
  pending: SessionPlacePending
  onPendingChange: (pending: SessionPlacePending) => void
  /** The message leaves its project: its references to that project's files become their paths. */
  filesToText: () => void
  /** Gives the keyboard back to the message box, its caret where it was. */
  focusMessage: () => void
}

/**
 * The line under the message box, the same in every chat of the session: where the session works, then where its
 * branch stands (`status`, `BranchStatus`). While nothing was sent (`place`, `sessionMovable`) the branch and the
 * environment are pickers; after it, `project › branch · environment` as text. The project's avatar always shows; in a
 * narrow composer its name goes first, then branch and environment are cut; the status keeps its room. In No project:
 * "No project" alone. A traced session adds "Traced" (`TracedMark`) after it, never cut.
 */
export function PlaceLine({
  meta,
  project,
  branch,
  environment,
  place,
  picking,
  status,
  onTracing
}: {
  meta: SessionMeta
  /** The project's name. */
  project: string
  /** The branch git reports (none outside git). */
  branch?: string
  /** The environment's current name. */
  environment?: string
  place?: SessionPlace
  picking: PlacePicking
  /** The branch's state and its action; nothing outside git or while loading. */
  status: ReactNode
  /** The session's chats are traced (features/tracing `isTraced`): "Traced", which opens its tracing settings. */
  onTracing?: () => void
}) {
  const noProject = isNoProject(meta.project)
  return (
    <div className="@container mt-1.5 flex h-6 min-w-0 items-center gap-2 px-1 text-xs text-muted-foreground">
      <div className="flex min-w-0 flex-1 items-center">
        {noProject ? null : place?.project ? (
          <ProjectPicker meta={meta} name={project} project={place.project} picking={picking} />
        ) : (
          <ProjectAvatar path={meta.project} className="mr-1.5" />
        )}
        {noProject ? (
          // Nothing to pick or name but the place, so it shows in a narrow composer too.
          <span className="min-w-0 truncate">{project}</span>
        ) : place ? (
          <>
            {!place.project && <span className="mr-1 hidden shrink-0 @lg:inline">{project}</span>}
            <PlacePickers meta={meta} environment={environment} place={place} picking={picking} />
          </>
        ) : (
          <>
            <span className="hidden shrink-0 @lg:inline">
              {project}
              {(branch || environment) && <span aria-hidden>&nbsp;{meta.draft ? '·' : '›'}&nbsp;</span>}
            </span>
            {branch && <span className="min-w-0 truncate">{branch}</span>}
            {branch && environment && <span className="shrink-0">&nbsp;·&nbsp;</span>}
            {environment && <span className="min-w-0 truncate">{environment}</span>}
          </>
        )}
        {onTracing && (
          <>
            <span aria-hidden className="shrink-0 pl-1">
              ·
            </span>
            <TracedMark onOpen={onTracing} />
          </>
        )}
      </div>
      {status}
    </div>
  )
}

/** The new session page's project: the list of "Start session in", above the line. */
function ProjectPicker({ meta, name, project, picking }: { meta: SessionMeta; name: string; project: NonNullable<SessionPlace['project']>; picking: PlacePicking }) {
  const { disabled, pending, onPendingChange, filesToText, focusMessage } = picking
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState(false)
  const pick = (choice: Project) => {
    setPicked(true)
    setOpen(false)
    if (pending || choice.path === meta.project) return
    onPendingChange('project')
    void project.onChange(choice, filesToText).finally(() => onPendingChange(null)).catch(ignore)
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setPicked(false)
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="quiet" size="xs" className="shrink-0" disabled={disabled || !!pending} aria-label={`Project: ${name}`}>
          <ProjectAvatar path={meta.project} />
          <span className="hidden max-w-48 truncate @lg:inline">{name}</span>
          <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        padding="none"
        className="w-60"
        aria-label="Start session in"
        onOpenAutoFocus={focusPicker}
        onCloseAutoFocus={(e) => {
          if (!picked) return
          e.preventDefault()
          focusMessage()
        }}
      >
        <StartSessionPicker projects={project.projects} marked={(path) => path !== meta.project && hasUnsent(path)} onPick={(choice) => typeof choice !== 'string' && pick(choice)} />
      </PopoverContent>
    </Popover>
  )
}

/** The branch and environment of a session nothing was sent in yet: changing one may make the session again. */
function PlacePickers({ meta, environment, place, picking }: { meta: SessionMeta; environment?: string; place: SessionPlace; picking: PlacePicking }) {
  const { disabled, pending, onPendingChange, focusMessage } = picking
  const selected = place.environments.find((e) => e.id === meta.environment?.id)
  const branches = useProjectBranches(meta.project, place.git, selected?.branch)
  const choice = currentChoice(meta)
  const label = placeLabel(choice, branches.current, branches.base)
  const change = (kind: 'environment' | 'folder', value: SessionPlaceChange) => {
    if (pending) return
    onPendingChange(kind)
    void place.onChange(value).finally(() => onPendingChange(null)).catch(ignore)
  }
  const name = environment ?? 'Default'
  return (
    <>
      {place.git && (
        <PlaceMenu
          project={meta.project}
          choice={choice}
          branches={branches}
          onChoose={(next) => !sameChoice(next, choice) && change('folder', next.kind === 'folder' ? { worktree: false } : { worktree: true, copy: next.copy })}
          onPicked={focusMessage}
        >
          <Button variant="quiet" size="xs" className="min-w-0" disabled={disabled || !!pending} aria-label={`Branch: ${label}`}>
            {pending === 'folder' ? <Spinner data-icon="inline-start" /> : <PlaceIcon choice={choice} />}
            <span className="max-w-64 truncate">{label}</span>
            <ChevronDownIcon data-icon="inline-end" />
          </Button>
        </PlaceMenu>
      )}
      <EnvironmentMenu
        environments={place.environments}
        selected={meta.environment?.id ?? ''}
        git={place.git}
        onSelect={(id) => id !== meta.environment?.id && change('environment', { environment: id })}
        onEdit={place.onEditEnvironments}
      >
        <Button variant="quiet" size="xs" className="min-w-0" disabled={disabled || !!pending} aria-label={`Environment: ${name}`}>
          {pending === 'environment' ? <Spinner data-icon="inline-start" /> : <LayersIcon data-icon="inline-start" />}
          <span className="truncate">{name}</span>
          <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </EnvironmentMenu>
    </>
  )
}
