import { useMemo, useSyncExternalStore } from 'react'
import type { PageSession } from '@renshi/app-sdk'
import type { ProjectSettings } from '../../../../shared/core/projects'
import { sessionInfo } from '../../shared'

/**
 * The session a page of an app with `"session": true` reads (`useSession()`), as core's session screen tells it
 * (`noteAppSession`): its place, its branch, and its folder's git status as the Changes poll sees it. `changed` moves each
 * time that status does: git ignores what it ignores, so a run writing its results there does not make them old.
 */

/** What core tells of a session on screen. */
export interface AppSessionPlace {
  id: string
  title: string
  project: string
  cwd: string
  /** Its environment's id. */
  environment?: string
  /** Nothing sent yet: an app gets no session from it (main says the same, `AppsHost.session`). */
  draft: boolean
}

interface Noted {
  place: AppSessionPlace
  branch?: string
  /** The last status seen (the same object while nothing changed), null outside git, undefined before the first. */
  status: unknown
  changed: number
}

const noted = new Map<string, Noted>()
const listeners = new Set<() => void>()

/** Core's session screen, each time the session, its branch or its git status changes. */
export function noteAppSession(place: AppSessionPlace, branch: string | undefined, status: unknown) {
  const before = noted.get(place.id)
  const changed = status === null ? 0 : status === undefined || status === before?.status ? (before?.changed ?? 0) : (before?.changed ?? 0) + 1
  const next: Noted = { place, branch, status: status ?? before?.status, changed }
  if (before && JSON.stringify([before.place, before.branch, before.changed]) === JSON.stringify([place, branch, changed])) {
    before.status = next.status
    return
  }
  noted.set(place.id, next)
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** What a page reads of a session core told of, with its project's settings; undefined in a draft. */
export function pageSession(found: Noted | undefined, project: ProjectSettings | undefined): PageSession | undefined {
  if (!found || found.place.draft) return undefined
  const { place, branch, changed } = found
  return { ...sessionInfo({ ...place, environment: place.environment ? { id: place.environment } : undefined }, project, branch), changed }
}

/** What core told of a session last (the same object until it tells something new). */
export const notedSession = (id: string) => noted.get(id)

/** The session `sessionId` as its tab's page reads it; undefined outside one, or in a draft. */
export function useFrameSession(sessionId: string | undefined, settings: { projects: Record<string, ProjectSettings> }): PageSession | undefined {
  const found = useSyncExternalStore(subscribe, () => (sessionId ? notedSession(sessionId) : undefined))
  const project = found ? settings.projects[found.place.project] : undefined
  return useMemo(() => pageSession(found, project), [found, project])
}
