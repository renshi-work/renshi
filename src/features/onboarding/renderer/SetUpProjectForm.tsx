import { useState, type ElementType } from 'react'
import type { CreateSessionOptions } from '../../../shared/core/sessions'
import type { Project } from '../../../shared/core/projects'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { AgentPicker, ModelPicker, pickAgent, tellDropped, useCatalogs, useProviders } from '../../agents/renderer'
import { startingModel, type ModelValue } from '../../agents/shared'
import { useSettings } from '@/hooks/use-settings'
import { projectLocation, setupSessionRequest } from './project-setup'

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
  // The session starts on the default permissions: a model or agent without that mode says so.
  const permission = settings.defaultPermissionMode
  const location = projectLocation(project)
  const pick = (next: ModelValue, dropped?: string) => {
    setPicked(next)
    tellDropped(dropped)
  }

  return (
    <form
      // min-w-0: a grid item (the dialog) otherwise widens to the path's full length.
      className="flex min-w-0 flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        onStart(setupSessionRequest(project, model, settings))
      }}
    >
      <div className="flex flex-col gap-1">
        <Title className="pr-6 text-lg font-medium wrap-break-word">Set up {project.name} with the agent</Title>
        {/* Cut from the start: the end of the path names the folder. */}
        <p dir="rtl" title={location} className="truncate text-left font-mono text-xs text-muted-foreground">
          <bdi dir="ltr">{location}</bdi>
        </p>
      </div>
      <div className="flex items-center gap-2">
        {/* Switching agent resets the model to that agent's defaults. */}
        <AgentPicker
          value={model.provider}
          onChange={(provider) => {
            const { value, dropped } = pickAgent(catalogs, settings, model, permission, provider)
            pick(value, dropped)
          }}
        />
        <ModelPicker value={model} permission={permission} onChange={(patch, dropped) => pick({ ...model, ...patch }, dropped)} />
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
