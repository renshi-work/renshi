import { useState, type ElementType } from 'react'
import { agentSwitch } from '../../agents/shared'
import type { CreateSessionOptions } from '../../../shared/core/sessions'
import type { Project } from '../../../shared/core/projects'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { AgentPicker } from '../../agents/renderer'
import { ModelPicker } from '../../agents/renderer'
import { type ModelValue } from '../../agents/shared'
import { useCatalogs, useProviders } from '../../agents/renderer'
import { useSettings } from '@/hooks/use-settings'
import { projectLocation, setupSessionRequest } from './project-setup'
import { startingModel } from '../../agents/shared'

/**
 * The confirm step after adding a project: "Set up ‹project› with the agent", the agent and model, Start
 * setup / Skip. Start setup is where the agent starts spending tokens, hence the step. Shared by
 * the first launch and the dialog shown when a project is added later.
 */
export function SetUpProjectForm({
  project,
  titleAs: Title = 'h1',
  onStart,
  onSkip
}: {
  project: Project
  /** The heading element (DialogTitle in the dialog). */
  titleAs?: ElementType
  onStart: (request: CreateSessionOptions) => void
  onSkip: () => void
}) {
  const settings = useSettings()
  const providers = useProviders()
  const catalogs = useCatalogs()
  // Follows the agents' status until the user picks (it may still be loading when the form opens).
  const [picked, setPicked] = useState<ModelValue | null>(null)
  const model = picked ?? startingModel(settings, providers, catalogs)

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        onStart(setupSessionRequest(project, model, settings))
      }}
    >
      <div className="flex flex-col gap-1">
        <Title className="text-lg font-medium">Set up {project.name} with the agent</Title>
        <p className="truncate font-mono text-xs text-muted-foreground">{projectLocation(project)}</p>
      </div>
      <div className="flex items-center gap-2">
        {/* Switching agent resets the model to that agent's defaults. */}
        <AgentPicker value={model.provider} onChange={(p) => setPicked({ ...model, ...agentSwitch(settings, p, catalogs) })} />
        <ModelPicker value={model} onChange={(patch) => setPicked({ ...model, ...patch })} />
        <Button type="button" variant="ghost" className="ml-auto" onClick={onSkip}>
          Skip
        </Button>
        <Button type="submit" autoFocus>
          Start setup
          <Kbd data-icon="inline-end">↵</Kbd>
        </Button>
      </div>
    </form>
  )
}
