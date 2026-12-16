import { AlertCircleIcon, FolderOpenIcon, GlobeIcon, RotateCwIcon, SquarePenIcon } from 'lucide-react'
import type { AppObject } from '../../../features/apps/shared'
import type { CreateSessionOptions } from '../../../shared/core/sessions'
import type { Project } from '../../../shared/core/projects'
import { Alert, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { Kbd } from '@renshi/design/components/kbd'
import { Spinner } from '@renshi/design/components/spinner'
import { AppMark } from '@/components/AppMark'
import type { AddProjectKind } from '@/lib/add-project'
import { SidebarToggle } from '@/components/SidebarToggle'
import { TitleBarSpacer } from '@/components/TitleBarSpacer'
import { shortcutLabel } from '@/lib/shortcuts'

/** Where a new session stands: nothing asked yet, being created (worktree and all), or failed. No `project`: No project. */
export type NewSessionState =
  | { state: 'idle' }
  | { state: 'creating'; project?: Project; /** In a separate copy rather than the project folder. */ separate: boolean }
  | { state: 'error'; project?: Project; error: string; retry: NewSessionRetry }

/** What "Try again" does: the new session page or the blank session (with the first message it was for), or the session with its first message. */
export type NewSessionRetry = { kind: 'draft'; message?: QuickStartMessage } | { kind: 'blank'; message?: QuickStartMessage } | { kind: 'create'; request: CreateSessionOptions }

/**
 * What a blank session starts with: a first message written in the composer, with the apps' items it starts on as
 * pills before the words (`send`: the message goes at once).
 */
export type QuickStartMessage = { appItems?: AppObject[]; prompt: string; send?: boolean }

/** The screen between sessions, and while one is being created. */
export function NewSession({
  status,
  projects,
  onNew,
  onRetry,
  onAddProject,
  onSettings
}: {
  status: NewSessionState
  /** Most recently used first. */
  projects: Project[]
  /** The new session page of that project. */
  onNew: (project: string) => void
  onRetry: (project: Project | undefined, retry: NewSessionRetry) => void
  onAddProject: (kind: AddProjectKind) => void
  onSettings: () => void
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-11 shrink-0 items-center app-drag">
        <SidebarToggle />
        <TitleBarSpacer className="ml-auto" />
      </header>
      <div className="flex flex-1 overflow-y-auto px-5 pb-10">
        {status.state === 'creating' ? (
          <Empty className="m-auto">
            <EmptyHeader>
              <EmptyMedia>
                <Spinner />
              </EmptyMedia>
              <EmptyTitle>{status.project ? `Starting a session in ${status.project.name}` : 'Starting a session'}</EmptyTitle>
              {status.project && (
                <EmptyDescription>
                  {status.separate ? 'Creating its new branch in a separate copy, so your project folder stays as it is.' : 'Opening the project folder.'}
                </EmptyDescription>
              )}
            </EmptyHeader>
          </Empty>
        ) : status.state === 'error' ? (
          <div className="m-auto flex w-full max-w-lg flex-col gap-4">
            <Alert variant="destructive">
              <AlertCircleIcon />
              <AlertTitle>{status.project ? `Could not start a session in ${status.project.name}` : 'Could not start the session'}</AlertTitle>
              <AlertDescription>{status.error}</AlertDescription>
            </Alert>
            <div className="flex gap-2">
              <Button onClick={() => onRetry(status.project, status.retry)}>
                <RotateCwIcon data-icon="inline-start" />
                Try again
              </Button>
              {status.project && (
                <Button variant="outline" onClick={onSettings}>
                  Project settings
                </Button>
              )}
            </div>
          </div>
        ) : projects.length === 0 ? (
          <div className="m-auto w-full animate-in duration-500 fade-in slide-in-from-bottom-2">
            <Empty>
              <EmptyHeader>
                <EmptyMedia>
                  <AppMark className="size-10" />
                </EmptyMedia>
                <EmptyTitle>Add the app you want to test</EmptyTitle>
                <EmptyDescription>
                  Open a folder on this computer or clone one of your GitHub repositories.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent className="flex-row justify-center">
                <Button onClick={() => onAddProject('folder')}>
                  <FolderOpenIcon data-icon="inline-start" />
                  Open project…
                </Button>
                <Button variant="outline" onClick={() => onAddProject('clone')}>
                  <GlobeIcon data-icon="inline-start" />
                  Clone from GitHub…
                </Button>
              </EmptyContent>
            </Empty>
          </div>
        ) : (
          <div className="m-auto w-full animate-in duration-500 fade-in slide-in-from-bottom-2">
            <Empty>
              <EmptyHeader>
                <EmptyMedia>
                  <AppMark className="size-10" />
                </EmptyMedia>
                <EmptyTitle>Start a session</EmptyTitle>
                <EmptyDescription>Start a session in one of your projects, or pick a session in the sidebar.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <div className="flex w-full flex-col gap-1.5">
                  {projects.slice(0, 5).map((p) => (
                    <Button key={p.path} variant="outline" size="lg" className="justify-start" onClick={() => onNew(p.path)}>
                      <span className="truncate">{p.name}</span>
                      {projects.length === 1 ? (
                        <Kbd className="ml-auto">{shortcutLabel('mod+n')}</Kbd>
                      ) : (
                        <SquarePenIcon data-icon="inline-end" className="ml-auto" />
                      )}
                    </Button>
                  ))}
                </div>
              </EmptyContent>
            </Empty>
          </div>
        )}
      </div>
    </div>
  )
}
