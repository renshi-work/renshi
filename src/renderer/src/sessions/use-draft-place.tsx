import { useEffect, useState } from 'react'
import type { Project } from '../../../shared/core/projects'
import type { SessionMeta } from '../../../shared/core/sessions'
import { closeViewsLeaving, MoveDraftDialog, openViewsLeaving, type DraftMoveAsked } from '../../../features/apps/renderer'
import { useProjects } from '@/hooks/use-projects'
import { hasUnsent } from '@/sessions/unsent'
import { dispatchPills, tabPill } from '@/workspace/pills'

/**
 * What a change of the new session page's place does to its open workspace. Another project (`move`, the project
 * picker's): the views its sessions do not show are asked about first (`MoveDraftDialog`, its `dialog`), then their
 * pills close as the message goes there; the browsers stay. A message already waiting there opens instead, and this page
 * stays as it is, so nothing is asked. A separate copy chosen closes Files: it shows the project folder, and the copy
 * is made at Send.
 */
export function useDraftPlace(meta: SessionMeta, browsers: readonly string[], onMove: (project: Project, beforeMove: () => void) => Promise<void>) {
  const projects = useProjects()
  const [asked, setAsked] = useState<(DraftMoveAsked & { answer: (move: boolean) => void }) | null>(null)
  const sessionId = meta.id
  const separate = !!meta.draft?.separate
  useEffect(() => {
    if (separate) dispatchPills(sessionId, { type: 'close', key: tabPill('files') })
  }, [separate, sessionId])

  const move = async (project: Project, beforeMove: () => void) => {
    const views = hasUnsent(project.path) ? [] : openViewsLeaving(sessionId, project, projects)
    if (views.length && !(await new Promise<boolean>((answer) => setAsked({ project, views, answer })))) return
    return onMove(project, () => {
      beforeMove()
      closeViewsLeaving(sessionId, project, projects)
    })
  }
  const answer = (go: boolean) => {
    asked?.answer(go)
    setAsked(null)
  }
  return { move, dialog: <MoveDraftDialog asked={asked} browsers={browsers} onAnswer={answer} /> }
}
