import { useEffect, useState } from 'react'
import { ArrowLeftIcon, FolderOpenIcon, GlobeIcon, RotateCwIcon } from 'lucide-react'
import type { CreateSessionOptions } from '../../../shared/core/sessions'
import type { Project } from '../../../shared/core/projects'
import { PRIVACY_POLICY_URL, telemetryNotice } from '../../../shared/core/telemetry'
import { Alert, AlertDescription } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { Spinner } from '@renshi/design/components/spinner'
import { AGENT_GREETING_INDENT, AgentGreeting } from './AgentGreeting'
import { AppMark } from '@/components/AppMark'
import { CloneRepoDialog } from '@/sidebar/CloneRepoDialog'
import { ComputerChecks } from './ComputerChecks'
import { SetUpProjectForm } from './SetUpProjectForm'
import { TitleBarSpacer } from '@/components/TitleBarSpacer'
import { UserNameForm } from './UserNameForm'
import { setupComplete } from './checks'
import { refreshSystemChecks, useSystemChecks } from './use-system-checks'
import { useTelemetryScope } from '@/hooks/use-telemetry-scope'
import { isMac } from '@/lib/platform'
import { trackUi } from '@/lib/telemetry'
import { errorMessage } from '@/lib/errors'
import { ignore } from '@/lib/report'
import { cn } from '@/lib/utils'
import { projectsClient, systemClient } from '@/lib/clients'

/**
 * `name`: the agent asks what to call the user; `only` = installs onboarded before it was asked, which
 * go back to the app after it. `computer` may carry a project just added while git or an agent was
 * missing (Continue then goes to its confirm step), and `greet` the name just given (the agent greets).
 */
export type OnboardingStep =
  | { step: 'name'; only?: boolean }
  | { step: 'computer'; project?: Project; greet?: string }
  | { step: 'project' }
  | { step: 'confirm'; project: Project }

/**
 * First launch (and adding a project while git or an agent is missing): full window, no sidebar.
 * Your name (the agent asks) → Your computer → Add your project → Set up ‹project› with the agent.
 * Start setup creates the setup session; Skip opens a blank session in the project.
 */
export function Onboarding({
  initial,
  onStart,
  onSkip,
  onNamed,
  onGitSettings
}: {
  initial: OnboardingStep
  onStart: (request: CreateSessionOptions) => void
  /** Skip at the confirm step: the project stays, no setup session starts. */
  onSkip: (project: Project) => void
  /** The name was given on a `name` step with `only`. */
  onNamed: () => void
  onGitSettings: () => void
}) {
  const [step, setStep] = useState<OnboardingStep>(initial)
  const { checks, checking } = useSystemChecks()
  const ready = !!checks && setupComplete(checks)
  const scope = useTelemetryScope()
  const notice = step.step === 'name' && scope ? telemetryNotice(scope) : null

  // Installs and sign-ins happen in a terminal: look again when the user comes back.
  useEffect(() => {
    if (step.step !== 'computer') return
    const onFocus = () => void refreshSystemChecks()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [step.step])

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      {/* No sidebar: on macOS the header leaves room for the traffic lights. */}
      <header className={cn('flex h-11 shrink-0 items-center pr-3 app-drag', isMac ? 'pl-20' : 'pl-3')}>
        {step.step !== 'name' && (step.step !== 'computer' || step.greet) && (
          <Button
            variant="ghost"
            size="sm"
            className="app-no-drag"
            onClick={() => setStep(step.step === 'confirm' ? { step: 'project' } : step.step === 'computer' ? { step: 'name' } : { step: 'computer' })}
          >
            <ArrowLeftIcon data-icon="inline-start" />
            Back
          </Button>
        )}
        <TitleBarSpacer className="ml-auto" />
      </header>
      <div className="flex flex-1 overflow-y-auto px-5 pb-10">
        <div key={step.step} className="m-auto flex w-full max-w-lg animate-in flex-col gap-6 duration-500 fade-in slide-in-from-bottom-2">
          {step.step === 'name' ? (
            <UserNameForm
              onSaved={(name) => {
                trackUi({ event: 'onboarding_step_completed', step: 'name', returning: !!step.only })
                if (step.only) onNamed()
                else setStep({ step: 'computer', greet: name })
              }}
            />
          ) : step.step === 'computer' ? (
            <>
              {step.greet ? (
                <AgentGreeting>
                  <p>Nice to meet you, {step.greet}. First, let's check your computer has what I need to work.</p>
                </AgentGreeting>
              ) : (
                <div className="flex flex-col items-center gap-3 text-center">
                  <AppMark className="size-10" />
                  <h1 className="text-lg font-medium">Welcome to Renshi</h1>
                  <p className="text-sm text-muted-foreground">Your computer</p>
                </div>
              )}
              <div className={cn('flex flex-col gap-6', step.greet && AGENT_GREETING_INDENT)}>
              {checks ? (
                <ComputerChecks checks={checks} onGitSettings={onGitSettings} />
              ) : (
                <Spinner className="mx-auto" />
              )}
              <form
                className="flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!ready) return
                  trackUi({ event: 'onboarding_step_completed', step: 'computer' })
                  setStep(step.project ? { step: 'confirm', project: step.project } : { step: 'project' })
                }}
              >
                <Button type="button" variant="ghost" size="sm" disabled={checking} onClick={() => void refreshSystemChecks()}>
                  {checking ? <Spinner data-icon="inline-start" /> : <RotateCwIcon data-icon="inline-start" />}
                  Check again
                </Button>
                <Button type="submit" className="ml-auto" disabled={!ready} autoFocus={ready}>
                  Continue
                  {ready && <Kbd data-icon="inline-end">↵</Kbd>}
                </Button>
              </form>
              </div>
            </>
          ) : step.step === 'project' ? (
            <AddProject
              onAdded={(project) => {
                trackUi({ event: 'onboarding_step_completed', step: 'project' })
                setStep({ step: 'confirm', project })
              }}
            />
          ) : (
            <SetUpProjectForm
              key={step.project.path}
              project={step.project}
              onStart={(request) => {
                trackUi({ event: 'onboarding_setup_choice', choice: 'start' })
                onStart(request)
              }}
              onSkip={() => {
                trackUi({ event: 'onboarding_setup_choice', choice: 'skip' })
                onSkip(step.project)
              }}
            />
          )}
        </div>
      </div>
      {notice && (
        <p className="shrink-0 animate-in px-5 pb-4 text-center text-xs text-muted-foreground duration-500 fade-in">
          {notice.line}{' '}
          <button
            type="button"
            className="rounded-sm underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            onClick={() => void systemClient.openExternal(PRIVACY_POLICY_URL).catch(ignore)}
          >
            Privacy policy
          </button>
        </p>
      )}
    </div>
  )
}

function AddProject({ onAdded }: { onAdded: (project: Project) => void }) {
  const [cloning, setCloning] = useState(false)
  const [error, setError] = useState('')

  const openFolder = async () => {
    const dir = await systemClient.pickFolder()
    if (!dir) return
    try {
      setError('')
      onAdded(await projectsClient.add(dir))
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-center text-lg font-medium">Add your project</h1>
      <div className="flex flex-col gap-2">
        <Button variant="outline" size="lg" className="justify-start" onClick={() => void openFolder()}>
          <FolderOpenIcon data-icon="inline-start" />
          Open folder…
        </Button>
        <Button variant="outline" size="lg" className="justify-start" onClick={() => setCloning(true)}>
          <GlobeIcon data-icon="inline-start" />
          Clone from GitHub…
        </Button>
      </div>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <CloneRepoDialog open={cloning} onOpenChange={setCloning} onCloned={onAdded} />
    </div>
  )
}
