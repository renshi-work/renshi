import { randomUUID } from 'node:crypto'
import { mkdirSync, rmdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative } from 'node:path'
import { NEW_SESSION_TITLE, nextSlot } from '../../shared/chats'
import { defaultEnvironment, findEnvironment } from '../../shared/core/environments'
import { errorMessage } from '../../shared/core/errors'
import { isNoProject, NO_PROJECT } from '../../shared/core/no-project'
import type { Project, ProjectEnvironment, ProjectSettings } from '../../shared/core/projects'
import type { CopyBranch, CreateSessionOptions, SessionMeta } from '../../shared/core/sessions'
import { FILES_FOLDER } from '../../shared/core/legacy-names'
import { hasCommits, mainCheckout } from '../platform/git'
import { isInside, realTarget } from '../platform/paths'
import { getProject, noProjectDir } from '../projects/projects'
import { getSettings } from '../settings'
import { newChatMeta } from './session'

/** Where a session would work: its project (or No project), environment and folder. */
export interface ResolvedPlace {
  /** `SessionMeta.project`. */
  project: string
  settings: ProjectSettings
  /** None in No project. */
  environment?: ProjectEnvironment
  /** A git project with a commit: the branch choice exists. */
  git: boolean
  /** The project to make a separate copy of; none in the project folder and in No project. */
  copyOf?: Project
  /** The separate copy's branch, when one was chosen; only with `copyOf`. */
  copy?: CopyBranch
}

/**
 * What the options ask for, else the project's defaults. A repository with no commit yet has nothing to branch from, so
 * it works in the project folder until its first commit. Throws for a project or an environment that is gone.
 */
export async function resolvePlace(opts: Pick<CreateSessionOptions, 'project' | 'environment' | 'worktree' | 'copy'>): Promise<ResolvedPlace> {
  if (isNoProject(opts.project)) return { project: NO_PROJECT, settings: {}, git: false }
  const project = getProject(opts.project)
  if (!project) throw new Error('Add the project first.')
  const settings = getSettings().projects[project.path] ?? {}
  const environment = opts.environment ? findEnvironment(settings, opts.environment) : defaultEnvironment(settings)
  if (!environment) throw new Error('That environment no longer exists. Choose another one.')
  const git = !!project.git && (await hasCommits(project.path))
  const separate = git && (opts.copy ? true : (opts.worktree ?? settings.worktrees !== false))
  const copy = separate && opts.copy && copyChoice(opts.copy)
  return { project: project.path, settings, environment, git, copyOf: separate ? project : undefined, ...(copy && { copy }) }
}

/** A copy choice as kept: the default (no base) is no choice. */
function copyChoice(copy: CopyBranch): CopyBranch | undefined {
  if ('existing' in copy) return copy.existing ? { existing: copy.existing } : undefined
  return copy.base ? { base: copy.base } : undefined
}

/** The folder a session works in without a separate copy: the project's, or its own in No project (`makeNoProjectFolder`). */
export const placeFolder = (project: string, id: string) => (isNoProject(project) ? join(noProjectDir(), id) : project)

/** `~/…` for a folder in the home folder, as messages name it. */
const homeRelative = (path: string) => (isInside(homedir(), path) ? join('~', relative(homedir(), path)) : path)

/**
 * Makes a No-project session's own folder. Refused inside a git repository (git walks up: the session would show that
 * repository's branch and changes as its own).
 */
export async function makeNoProjectFolder(cwd: string): Promise<void> {
  const dir = noProjectDir()
  try {
    mkdirSync(cwd, { recursive: true })
  } catch (err) {
    throw new Error(`The folder ${homeRelative(dir)} could not be created: ${errorMessage(err).replace(/\.$/, '')}.`, { cause: err })
  }
  if ((await mainCheckout(cwd)) === null) return
  undoNoProjectFolder(cwd)
  throw new Error(`${homeRelative(dir)} is inside a git repository.`)
}

/** Removes the folder of a No-project session that was not created: Renshi's own files, then the folder if nothing else is in it. */
export function undoNoProjectFolder(cwd: string): void {
  if (!insideNoProjectDir(cwd)) return
  rmSync(join(cwd, FILES_FOLDER), { recursive: true, force: true })
  try {
    rmdirSync(cwd)
  } catch {
    // Never made, or it holds something else: kept.
  }
}

/** A No-project session's folder really is inside the No-project folder (links resolved), so deleting it is safe. */
export function insideNoProjectDir(cwd: string): boolean {
  const root = realTarget(noProjectDir())
  const target = realTarget(cwd)
  return !!root && !!target && isInside(root, target)
}

/** An environment as a session keeps it. */
export const environmentRef = (environment: ProjectEnvironment | undefined): SessionMeta['environment'] => environment && { id: environment.id, name: environment.name }

/** A new session's meta outside any copy, with its first chat (the caller sets `cwd` and `worktree` for a copy). */
export function newSessionMeta({ project, environment }: ResolvedPlace, opts: CreateSessionOptions): SessionMeta {
  const id = randomUUID()
  const now = Date.now()
  const chat = newChatMeta(id, nextSlot([]), opts)
  return {
    id,
    title: opts.title?.trim() || NEW_SESSION_TITLE,
    project,
    cwd: placeFolder(project, id),
    worktree: undefined,
    files: 'session',
    environment: environmentRef(environment),
    startUrl: (opts.startUrl ?? environment?.url)?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
    activityAt: now,
    chats: [chat],
    activeChat: chat.id
  }
}
