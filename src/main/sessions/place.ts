import { randomUUID } from 'node:crypto'
import { NEW_SESSION_TITLE, nextSlot } from '../../shared/chats'
import { defaultEnvironment, findEnvironment } from '../../shared/core/environments'
import type { Project, ProjectEnvironment, ProjectSettings } from '../../shared/core/projects'
import type { CreateSessionOptions, SessionMeta } from '../../shared/core/sessions'
import { hasCommits } from '../platform/git'
import { getProject } from '../projects/projects'
import { getSettings } from '../settings'
import { newChatMeta } from './session'

/** Where a session would work: its project, environment and folder. */
export interface ResolvedPlace {
  project: Project
  settings: ProjectSettings
  environment: ProjectEnvironment
  /** A git project with a commit: the branch choice exists. */
  git: boolean
  /** In a separate copy rather than the project folder. */
  separate: boolean
}

/**
 * What the options ask for, else the project's defaults. A repository with no commit yet has nothing to branch from, so
 * it works in the project folder until its first commit. Throws for a project or an environment that is gone.
 */
export async function resolvePlace(opts: Pick<CreateSessionOptions, 'project' | 'environment' | 'worktree'>): Promise<ResolvedPlace> {
  const project = getProject(opts.project)
  if (!project) throw new Error('Add the project first.')
  const settings = getSettings().projects[project.path] ?? {}
  const environment = opts.environment ? findEnvironment(settings, opts.environment) : defaultEnvironment(settings)
  if (!environment) throw new Error('That environment no longer exists. Choose another one.')
  const git = !!project.git && (await hasCommits(project.path))
  return { project, settings, environment, git, separate: git && (opts.worktree ?? settings.worktrees !== false) }
}

/** A new session's meta in the project folder, with its first chat (the caller sets `cwd` and `worktree` for a copy). */
export function newSessionMeta({ project, environment }: ResolvedPlace, opts: CreateSessionOptions): SessionMeta {
  const id = randomUUID()
  const now = Date.now()
  const chat = newChatMeta(id, nextSlot([]), opts)
  return {
    id,
    title: opts.title?.trim() || NEW_SESSION_TITLE,
    project: project.path,
    cwd: project.path,
    files: 'session',
    environment: { id: environment.id, name: environment.name },
    startUrl: (opts.startUrl ?? environment.url)?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
    activityAt: now,
    chats: [chat],
    activeChat: chat.id
  }
}
