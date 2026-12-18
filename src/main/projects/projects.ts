import { app } from 'electron'
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import type { Project } from '../../shared/core/projects'
import { CURRENT_NAMES } from '../../shared/core/legacy-names'
import { isNoProject, NO_PROJECT } from '../../shared/core/no-project'
import { isArray, readJson, writeJsonAtomic } from '../platform'
import { clone, githubSlug, isRepoRoot, mainCheckout, parseGithub, repoName } from '../platform/git'
import { getSettings } from '../settings'
import { detectTests } from '../../features/tests/main'

const file = () => join(app.getPath('userData'), 'projects.json')

let projects: Project[] | null = null
const listeners = new Set<(projects: Project[]) => void>()

function load(): Project[] {
  projects ??= readJson<Project[]>(file(), { fallback: [], guard: isArray })
  return projects
}

function save(next: Project[]) {
  writeJsonAtomic(file(), next, { space: 2 })
  projects = next
  for (const l of listeners) l(next)
}

export function onProjectsChange(listener: (projects: Project[]) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const listProjects = () => load()
export const getProject = (path: string) => load().find((p) => p.path === path)

export const reposDir = () => getSettings().reposDir.trim() || join(homedir(), 'renshi', 'repos')
export const workspacesDir = () => getSettings().workspacesDir.trim() || join(homedir(), 'renshi', 'workspaces')
/**
 * Where No-project sessions work, one folder each (`<dir>/<session id>`): `RENSHI_NO_PROJECT_DIR` for tests and
 * try runs, else `~/renshi/no-project`.
 */
export const noProjectDir = () => process.env[`${CURRENT_NAMES.envPrefix}NO_PROJECT_DIR`] || join(homedir(), CURRENT_NAMES.slug, NO_PROJECT)

async function describe(path: string): Promise<Project> {
  const git = await isRepoRoot(path)
  return { path, name: basename(path), addedAt: Date.now(), git, github: git ? await githubSlug(path) : undefined, tests: await detectTests(path) }
}

/** Looks for Playwright in a project's folder again and saves the result. */
export async function detectProjectTests(path: string): Promise<Project> {
  if (!getProject(path)) throw new Error('That project was removed.')
  const tests = await detectTests(path)
  const project = getProject(path)
  if (!project) throw new Error('That project was removed.')
  if (JSON.stringify(tests) === JSON.stringify(project.tests)) return project
  const updated = { ...project, tests }
  save(load().map((p) => (p.path === path ? updated : p)))
  return updated
}

/** Checks every project for Playwright, at launch: configs come and go with the code. */
export async function detectAllProjectTests() {
  for (const p of load()) {
    try {
      await detectProjectTests(p.path)
    } catch {
      /* removed meanwhile */
    }
  }
}

/** When a project that was no repository was last looked at, so a poll asks git again at most once a minute. */
const lookedAt = new Map<string, number>()
const LOOK_AGAIN_MS = 60_000

/**
 * A project that was no Git repository when it was added may have become one (`git init` in it): a session's git read
 * found a branch there, so look again, and from then on it is one (what needs a repository shows in its sessions). Never
 * the other way: a repository whose `.git` went for a moment stays one.
 */
export async function noticeRepository(path: string, now = Date.now()): Promise<void> {
  const project = getProject(path)
  if (!project || project.git || now - (lookedAt.get(path) ?? -Infinity) < LOOK_AGAIN_MS) return
  lookedAt.set(path, now)
  if (!(await isRepoRoot(path))) return
  const github = await githubSlug(path)
  save(load().map((p) => (p.path === path ? { ...p, git: true, ...(github && { github }) } : p)))
}

/** Adds a folder. A folder inside a git repository (or one of its worktrees) adds the repository's main checkout. */
export async function addProject(input: string): Promise<Project> {
  const folder = resolve(input.trim())
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Error(`${folder} is not a folder.`)
  const path = (await mainCheckout(folder)) ?? folder
  const existing = getProject(path)
  if (existing) return existing
  const project = await describe(path)
  save([...load(), project])
  return project
}

/**
 * Sessions from before projects existed keep their folder as their project,
 * even when it sits inside a repository, so their grouping does not change. No project is never one.
 */
export async function adoptLegacyFolders(paths: string[]) {
  const missing = [...new Set(paths)].filter((p) => !isNoProject(p) && !getProject(p))
  if (!missing.length) return
  const added = await Promise.all(missing.map(describe))
  save([...load(), ...added])
}

export function forgetProject(path: string) {
  save(load().filter((p) => p.path !== path))
}

export async function cloneProject(repo: string, parentDir: string): Promise<Project> {
  if (!repo.trim()) throw new Error('Enter a repository URL or pick one of your repositories.')
  const parent = resolve(parentDir.trim() || reposDir())
  const dest = join(parent, repoName(repo))
  if (existsSync(dest) && readdirSync(dest).length > 0) {
    // Already cloned there: add it instead of failing.
    const remote = await githubSlug(dest)
    if (remote && remote.toLowerCase() === parseGithub(repo)?.toLowerCase()) return addProject(dest)
    throw new Error(`${dest} already exists. Choose another location.`)
  }
  mkdirSync(parent, { recursive: true })
  await clone(repo, dest)
  return addProject(dest)
}
