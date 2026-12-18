import { useMemo, useState } from 'react'
import type { Project } from '../../../shared/core/projects'
import type { SessionMeta } from '../../../shared/core/sessions'
import { SetUpProjectDialog } from '../../../features/onboarding/renderer'
import { CloneRepoDialog } from '@/sidebar/CloneRepoDialog'
import { DeleteSessionDialog } from '@/sidebar/DeleteSessionDialog'
import { RemoveProjectDialog } from '@/sidebar/RemoveProjectDialog'
import { UnsavedQuestion } from '../../../features/files/renderer'
import { useRoutines } from '../../../features/routines/renderer'
import { ErrorDialog } from '@/screens/ErrorDialog'
import type { SessionStarter } from '@/sessions/start'

interface DialogsState {
  deleting: SessionMeta | null
  cloning: boolean
  /** A project just added: the "Set up ‹project› with the agent" step. */
  settingUp: Project | null
  removingProject: string | null
  addError: string
  /** A blank session's environment or folder could not change. */
  placeError: string
}

const CLOSED: DialogsState = {
  deleting: null,
  cloning: false,
  settingUp: null,
  removingProject: null,
  addError: '',
  placeError: ''
}

/** The app's dialogs over every screen: a handle that opens them, for `<AppDialogs>` to show. */
export function useAppDialogs() {
  const [state, setState] = useState(CLOSED)
  const actions = useMemo(() => {
    const set = (patch: Partial<DialogsState>) => setState((s) => ({ ...s, ...patch }))
    return {
      set,
      delete: (session: SessionMeta) => set({ deleting: session }),
      clone: () => set({ cloning: true }),
      setUp: (project: Project) => set({ settingUp: project }),
      removeProject: (path: string) => set({ removingProject: path }),
      addError: (error: string) => set({ addError: error }),
      placeError: (error: string) => set({ placeError: error })
    }
  }, [])
  return { state, ...actions }
}

export type AppDialogsHandle = ReturnType<typeof useAppDialogs>

/**
 * Delete a session, clone a repository, set up a project just added, remove a project,
 * and the two error dialogs (adding a project, changing where a blank session works).
 */
export function AppDialogs({
  dialogs,
  sessions,
  projects,
  starter,
  onDeleteSession,
  onRemoveProject,
  onProjectAdded,
  onShowFile
}: {
  dialogs: AppDialogsHandle
  sessions: SessionMeta[]
  projects: Project[]
  starter: SessionStarter
  onDeleteSession: (id: string) => void
  onRemoveProject: (path: string) => void
  onProjectAdded: (project: Project) => void
  /** A session's file, in its tab ("files", "artifacts"). */
  onShowFile: (tab: string, sessionId: string, id: string) => void
}) {
  const { state, set } = dialogs
  const { routines } = useRoutines()
  return (
    <>
      <DeleteSessionDialog session={state.deleting} onDelete={onDeleteSession} onClose={() => set({ deleting: null })} />
      <CloneRepoDialog
        open={state.cloning}
        onOpenChange={(open) => {
          set({ cloning: open })
          if (!open) starter.noProjectAdded()
        }}
        onCloned={onProjectAdded}
      />
      <SetUpProjectDialog
        project={state.settingUp}
        onStart={(request) => {
          set({ settingUp: null })
          void starter.startSession(request)
        }}
        onSkip={(project) => {
          set({ settingUp: null })
          starter.enterProject(project)
        }}
      />
      <RemoveProjectDialog
        project={projects.find((p) => p.path === state.removingProject) ?? null}
        sessions={sessions.filter((s) => s.project === state.removingProject).length}
        routines={routines.filter((r) => r.project === state.removingProject).length}
        onRemove={onRemoveProject}
        onClose={() => set({ removingProject: null })}
      />
      <UnsavedQuestion sessions={sessions} onShow={onShowFile} />
      <ErrorDialog title="Could not change where the session works" error={state.placeError} onClose={() => set({ placeError: '' })} />
      <ErrorDialog title="Could not add the project" error={state.addError} onClose={() => set({ addError: '' })} />
    </>
  )
}
