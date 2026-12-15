import type { ReactNode } from 'react'
import { ChevronDownIcon, LayersIcon } from 'lucide-react'
import type { ProjectEnvironment } from '../../../../shared/core/projects'
import type { SessionMeta, SessionPlaceChange } from '../../../../shared/core/sessions'
import { isNoProject } from '../../../../shared/core/no-project'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { EnvironmentMenu } from '@/chat/composer/EnvironmentMenu'
import { FolderModeIcon, FolderModeMenu, folderModeLabel, folderModeTrigger } from '@/chat/composer/FolderModeMenu'
import { useProjectBranches } from '@/chat/composer/use-project-branches'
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
}

/** Which picker's change is under way; the chat holds its message until it ends. */
export type SessionPlacePending = 'environment' | 'folder' | null

/** What the chat showing the line gives its pickers: its own running state and the change it holds Send for. */
export interface PlacePicking {
  disabled: boolean
  pending: SessionPlacePending
  onPendingChange: (pending: SessionPlacePending) => void
}

/**
 * The line under the message box, the same in every chat of the session: where the session works, then where its
 * branch stands (`status`, `BranchStatus`). While nothing was sent (`place`, `sessionMovable`) the branch and the
 * environment are pickers; after it, `project › branch · environment` as text. In a narrow composer the project's
 * name goes first, then branch and environment are cut; the status keeps its room. In No project: "No project" alone.
 */
export function PlaceLine({
  meta,
  project,
  branch,
  environment,
  place,
  picking,
  status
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
}) {
  return (
    <div className="@container mt-1.5 flex h-6 min-w-0 items-center gap-2 px-1 text-xs text-muted-foreground">
      <div className="flex min-w-0 flex-1 items-center">
        {isNoProject(meta.project) ? (
          // Nothing to pick or name but the place, so it shows in a narrow composer too.
          <span className="min-w-0 truncate">{project}</span>
        ) : place ? (
          <>
            <span className="mr-1 hidden shrink-0 @lg:inline">{project}</span>
            <PlacePickers meta={meta} environment={environment} place={place} picking={picking} />
          </>
        ) : (
          <>
            <span className="hidden shrink-0 @lg:inline">
              {project}
              {(branch || environment) && <span aria-hidden>&nbsp;›&nbsp;</span>}
            </span>
            {branch && <span className="min-w-0 truncate">{branch}</span>}
            {branch && environment && <span className="shrink-0">&nbsp;·&nbsp;</span>}
            {environment && <span className="min-w-0 truncate">{environment}</span>}
          </>
        )}
      </div>
      {status}
    </div>
  )
}

/** The branch and environment of a session nothing was sent in yet: changing one may make the session again. */
function PlacePickers({ meta, environment, place, picking }: { meta: SessionMeta; environment?: string; place: SessionPlace; picking: PlacePicking }) {
  const { disabled, pending, onPendingChange } = picking
  const selected = place.environments.find((e) => e.id === meta.environment?.id)
  const branches = useProjectBranches(meta.project, place.git, selected?.branch)
  const separate = !!meta.worktree
  const change = (kind: 'environment' | 'folder', value: SessionPlaceChange) => {
    if (pending) return
    onPendingChange(kind)
    void place.onChange(value).finally(() => onPendingChange(null)).catch(ignore)
  }
  const name = environment ?? 'Default'
  return (
    <>
      {place.git && (
        <FolderModeMenu separate={separate} branches={branches} onSelect={(value) => value !== separate && change('folder', { worktree: value })}>
          <Button variant="quiet" size="xs" className="min-w-0" disabled={disabled || !!pending} aria-label={folderModeLabel(separate, branches.current)}>
            {pending === 'folder' ? <Spinner data-icon="inline-start" /> : <FolderModeIcon separate={separate} />}
            <span className="truncate">{folderModeTrigger(separate, branches.current)}</span>
            <ChevronDownIcon data-icon="inline-end" />
          </Button>
        </FolderModeMenu>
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
