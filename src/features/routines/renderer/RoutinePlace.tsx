import { useState } from 'react'
import { ChevronDownIcon, LayersIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { defaultEnvironment, findEnvironment, projectEnvironments } from '../../../shared/core/environments'
import { isNoProject } from '../../../shared/core/no-project'
import type { Project } from '../../../shared/core/projects'
import { EnvironmentMenu } from '@/chat/composer/EnvironmentMenu'
import { FolderModeIcon, FolderModeMenu, folderModeLabel, folderModeTrigger } from '@/chat/composer/FolderModeMenu'
import { useProjectBranches } from '@/chat/composer/use-project-branches'
import { ProjectAvatar } from '@/components/ProjectAvatar'
import { useProjects } from '@/hooks/use-projects'
import { useSettings } from '@/hooks/use-settings'
import { placeName, recentProjects } from '@/lib/sessions'
import { projectPage, type SettingsPageId } from '@/settings/page-ids'
import { useSessionList } from '@/store/sessions/hooks'
import { focusPicker, StartSessionPicker } from '../../apps/renderer'
import type { RoutineState } from '../shared'
import { changeRoutine } from './actions'

/** Where the runs work, under the message as on the new session page: project, branch and environment, saved at once. */
export function RoutinePlace({ routine, onSettings }: { routine: RoutineState; onSettings: (page: SettingsPageId, target?: string) => void }) {
  const settings = useSettings()
  const projects = useProjects()
  const project = projects.find((p) => p.path === routine.project)
  const own = settings.projects[routine.project]
  // One deleted since: the runs take the project's default.
  const environment = findEnvironment(own, routine.environment) ?? defaultEnvironment(own)
  const branches = useProjectBranches(project?.path, !!project?.git, environment.branch)
  const separate = routine.worktree ?? own?.worktrees !== false
  return (
    <div className="@container mt-1.5 flex h-6 min-w-0 items-center px-1 text-xs text-muted-foreground">
      {isNoProject(routine.project) ? (
        <span className="px-1.5">{placeName(routine.project, projects)}</span>
      ) : (
        <>
          <ProjectPicker routine={routine} project={project} />
          {project?.git && (
            <FolderModeMenu separate={separate} branches={branches} onSelect={(worktree) => worktree !== separate && changeRoutine(routine.id, { worktree })}>
              <Button variant="quiet" size="xs" className="min-w-0" aria-label={`Branch: ${folderModeLabel(separate, branches.current)}`}>
                <FolderModeIcon separate={separate} />
                <span className="truncate">{folderModeTrigger(separate, branches.current)}</span>
                <ChevronDownIcon data-icon="inline-end" />
              </Button>
            </FolderModeMenu>
          )}
          <EnvironmentMenu
            environments={projectEnvironments(own)}
            selected={environment.id}
            git={!!project?.git}
            onSelect={(id) => id !== environment.id && changeRoutine(routine.id, { environment: id })}
            onEdit={() => onSettings(projectPage(routine.project), 'project-environments')}
          >
            <Button variant="quiet" size="xs" className="min-w-0" aria-label={`Environment: ${environment.name}`}>
              <LayersIcon data-icon="inline-start" />
              <span className="truncate">{environment.name}</span>
              <ChevronDownIcon data-icon="inline-end" />
            </Button>
          </EnvironmentMenu>
        </>
      )}
    </div>
  )
}

/** The project the runs work in: another one starts on its own default environment. */
function ProjectPicker({ routine, project }: { routine: RoutineState; project?: Project }) {
  const projects = useProjects()
  const sessions = useSessionList()
  const settings = useSettings()
  const [open, setOpen] = useState(false)
  const name = placeName(routine.project, projects)
  if (project && projects.length < 2) {
    return (
      <span className="flex shrink-0 items-center gap-1 px-1.5">
        <ProjectAvatar path={routine.project} />
        <span className="max-w-48 truncate">{name}</span>
      </span>
    )
  }
  const others = recentProjects(sessions, projects).flatMap((path) => projects.filter((p) => p.path === path && p !== project))
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="quiet" size="xs" className="shrink-0" aria-label={`Project: ${name}`}>
          <ProjectAvatar path={routine.project} />
          <span className="hidden max-w-48 truncate @lg:inline">{name}</span>
          <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" padding="none" className="w-60" aria-label="Run in" onOpenAutoFocus={focusPicker}>
        <StartSessionPicker
          title="Run in"
          projects={project ? [project, ...others] : others}
          onPick={(choice) => {
            // "Add project": only with none to choose, and then this picker is not shown.
            if (typeof choice === 'string') return
            setOpen(false)
            if (choice.path !== routine.project) changeRoutine(routine.id, { project: choice.path, environment: null, worktree: !!choice.git && settings.projects[choice.path]?.worktrees !== false })
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
