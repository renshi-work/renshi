import { useState } from 'react'
import type { Project } from '../../../shared/core/projects'
import { CommandDialog } from '@renshi/design/components/command'
import { focusPicker, StartSessionPicker } from '../../../features/apps/renderer'
import { hasUnsent } from './unsent'

interface Request {
  projects: Project[]
  resolve: (project: Project | null) => void
  /** What was chosen; undefined while the dialog is up. */
  choice?: Project | null
}

/** `ask(projects)` opens "Start session in" over the window, its first project highlighted; null when it is dismissed. */
export function useNewSessionDialog() {
  const [request, setRequest] = useState<Request | null>(null)
  const open = !!request && request.choice === undefined
  // Asked again while it is up (the shortcut): the one on screen goes on.
  const ask = (projects: Project[]) =>
    new Promise<Project | null>((resolve) => {
      if (open) return resolve(null)
      setRequest({ projects, resolve })
    })
  const answer = (choice: Project | null) => {
    if (!request || request.choice !== undefined) return
    setRequest({ ...request, choice })
    request.resolve(choice)
  }
  const dialog = request && (
    <CommandDialog
      open={open}
      onOpenChange={(next) => !next && answer(null)}
      title="Start session in"
      description="Choose the project of the new session"
      className="top-16 flex max-h-4/5 flex-col gap-0 sm:max-w-md motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none"
      onOpenAutoFocus={focusPicker}
      // A choice leads to the page's message box; dismissed, the focus goes back where it was.
      onCloseAutoFocus={(e) => request.choice && e.preventDefault()}
    >
      <StartSessionPicker projects={request.projects} marked={hasUnsent} onPick={(choice) => typeof choice !== 'string' && answer(choice)} />
    </CommandDialog>
  )
  return { ask, dialog }
}
