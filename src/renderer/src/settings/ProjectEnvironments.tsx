import { useState } from 'react'
import { ArrowRightIcon, ChevronRightIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import type { ProjectEnvironment } from '../../../shared/core/projects'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@renshi/design/components/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@renshi/design/components/collapsible'
import { Field, FieldContent, FieldDescription, FieldGroup, FieldTitle } from '@renshi/design/components/field'
import { BranchPicker } from '@/settings/BranchPicker'
import { DraftInput } from '@/settings/DraftInput'
import { HttpSignInEditor } from '@/settings/HttpSignInEditor'
import type { AvailableVariable } from '@/settings/VariableSelect'
import { applySettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

type SettingsAction = Parameters<typeof applySettings>[0]

/**
 * A project's environments, one card each: name, branch (git projects with worktrees), URL
 * and HTTP sign-in. Their variables are on the Variables tab. Exactly one is the default for
 * new sessions. Each change is its own action (`environment.*`, `sign-in.*`), checked in main.
 */
export function ProjectEnvironments({
  cwd,
  branches,
  environments,
  defaultEnvironment,
  variablesFor,
  onOpenVariable,
  onOpenVariables
}: {
  cwd: string
  /** Show the branch picker: the project is a git repository whose sessions get worktrees. */
  branches: boolean
  /** The variables an environment's sessions get. */
  variablesFor: (environmentId: string) => AvailableVariable[]
  /** Shows a variable's cell for this environment on the Variables tab (one just made for HTTP sign-in). */
  onOpenVariable: (key: string, environmentId: string) => void
  onOpenVariables: () => void
  environments: ProjectEnvironment[]
  defaultEnvironment: string
}) {
  const [error, setError] = useState('')
  const add = () => {
    const taken = new Set(environments.map((e) => e.name))
    let n = environments.length + 1
    while (taken.has(`Environment ${n}`)) n++
    setError('')
    applySettings({ type: 'environment.save', project: cwd, environment: { id: crypto.randomUUID(), name: `Environment ${n}` } }).catch((err) =>
      setError(errorMessage(err))
    )
  }

  return (
    <div className="flex flex-col gap-3">
      {environments.map((environment) => (
        <EnvironmentCard
          key={environment.id}
          cwd={cwd}
          branches={branches}
          variables={variablesFor(environment.id)}
          onOpenVariable={(key) => onOpenVariable(key, environment.id)}
          onOpenVariables={onOpenVariables}
          environment={environment}
          isDefault={environment.id === defaultEnvironment}
          removable={environments.length > 1}
        />
      ))}
      <div className="flex flex-col gap-2">
        <div>
          <Button variant="outline" size="sm" onClick={add}>
            <PlusIcon data-icon="inline-start" />
            Add environment
          </Button>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </div>
  )
}

function EnvironmentCard({
  cwd,
  branches,
  variables,
  onOpenVariable,
  onOpenVariables,
  environment,
  isDefault,
  removable
}: {
  cwd: string
  branches: boolean
  variables: AvailableVariable[]
  onOpenVariable: (key: string) => void
  onOpenVariables: () => void
  environment: ProjectEnvironment
  isDefault: boolean
  removable: boolean
}) {
  const signIns = environment.httpSignIns?.length ?? 0
  const [showSignIns, setShowSignIns] = useState(false)
  const [error, setError] = useState('')
  /** Applies a change; a refusal shows at the bottom of the card. */
  const apply = (action: SettingsAction) => {
    setError('')
    return applySettings(action).catch((err) => {
      setError(errorMessage(err))
      throw err
    })
  }
  const save = (fields: { name?: string; url?: string; branch?: string }, makeDefault?: boolean) =>
    void apply({ type: 'environment.save', project: cwd, environment: { id: environment.id, ...fields }, makeDefault }).catch(() => {})

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          <DraftInput
            key={environment.name}
            aria-label="Environment name"
            mono={false}
            className="w-56"
            value={environment.name}
            placeholder="Staging"
            onCommit={(name) => save({ name: name || 'Untitled environment' })}
          />
        </CardTitle>
        <CardAction className="flex items-center gap-1">
          {isDefault ? (
            <Badge variant="secondary">Default</Badge>
          ) : (
            <Button variant="ghost" size="xs" onClick={() => save({}, true)}>
              Make default
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={!removable}
            title={removable ? 'Delete environment' : 'A project needs at least one environment'}
            onClick={() => void apply({ type: 'environment.remove', project: cwd, id: environment.id }).catch(() => {})}
          >
            <Trash2Icon />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <FieldGroup className="gap-3">
          <Field orientation="horizontal">
            <FieldContent>
              <FieldTitle>URL</FieldTitle>
              <FieldDescription>Opened in the session’s browser and given to the agent.</FieldDescription>
            </FieldContent>
            <DraftInput
              key={environment.url}
              aria-label="URL"
              value={environment.url ?? ''}
              placeholder="localhost:3000"
              onCommit={(url) => save({ url })}
            />
          </Field>
          {branches && (
            <Field orientation="horizontal">
              <FieldContent>
                <FieldTitle>Branch</FieldTitle>
                <FieldDescription>Separate copies start from it.</FieldDescription>
              </FieldContent>
              <BranchPicker cwd={cwd} value={environment.branch} onChange={(branch) => save({ branch })} />
            </Field>
          )}
          <Collapsible open={showSignIns} onOpenChange={setShowSignIns} className="flex flex-col gap-3">
            <div>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="xs">
                  <ChevronRightIcon data-icon="inline-start" className={cn('transition-transform', showSignIns && 'rotate-90')} />
                  HTTP sign-in{signIns > 0 && ` (${signIns})`}
                </Button>
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent>
              <HttpSignInEditor cwd={cwd} environment={environment} variables={variables} apply={apply} onVariableCreated={onOpenVariable} />
            </CollapsibleContent>
          </Collapsible>
          <div>
            <Button variant="ghost" size="xs" onClick={onOpenVariables}>
              Variables
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </FieldGroup>
      </CardContent>
    </Card>
  )
}
