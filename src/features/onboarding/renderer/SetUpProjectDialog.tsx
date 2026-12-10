import type { CreateSessionOptions } from '../../../shared/core/sessions'
import type { Project } from '../../../shared/core/projects'
import { Dialog, DialogContent, DialogTitle } from '@renshi/design/components/dialog'
import { SetUpProjectForm } from './SetUpProjectForm'

/** After adding a project (sidebar, palette, File menu): set it up with the agent, or skip (also on dismiss). */
export function SetUpProjectDialog({
  project,
  onStart,
  onSkip
}: {
  project: Project | null
  onStart: (request: CreateSessionOptions) => void
  onSkip: (project: Project) => void
}) {
  return (
    <Dialog open={!!project} onOpenChange={(open) => !open && project && onSkip(project)}>
      <DialogContent className="sm:max-w-lg" aria-describedby={undefined}>
        {project && (
          <SetUpProjectForm
            key={project.path}
            project={project}
            titleAs={DialogTitle}
            onStart={onStart}
            onSkip={() => onSkip(project)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
