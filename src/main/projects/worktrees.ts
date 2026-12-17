import { mkdirSync, realpathSync, rmdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Project } from '../../shared/core/projects'
import type { Worktree } from '../../shared/core/sessions'
import {
  addWorktree,
  branchExists,
  createBranch,
  deleteBranch,
  fetchBase,
  git,
  githubUser,
  listWorktrees,
  pickedBase,
  removeWorktree,
  renameBranch,
  slugify,
  worktreeAt,
  worktreeBase,
  worktreeDirty
} from '../platform/git'
import { groupSpawn, killGroup, shellScript } from '../platform'
import { errorMessage } from '../../shared/core/errors'
import { workspacesDir } from './projects'
import { agentEnv, getSettings } from '../settings'

// Worktree folders get a short memorable name; the branch carries the descriptive one.
const PLACES = [
  'oslo', 'lima', 'kyoto', 'quito', 'dakar', 'hanoi', 'porto', 'cusco', 'tunis', 'perth',
  'bergen', 'lisbon', 'nairobi', 'havana', 'tbilisi', 'malmo', 'tallinn', 'bogota', 'cairo', 'delhi',
  'seville', 'valencia', 'geneva', 'ghent', 'riga', 'krakow', 'zagreb', 'split', 'naples', 'turin',
  'leeds', 'cork', 'galway', 'austin', 'denver', 'boston', 'quebec', 'halifax', 'osaka', 'busan',
  'taipei', 'manila', 'jakarta', 'hobart', 'nelson', 'tromso', 'reykjavik', 'marrakesh', 'fez', 'agadir'
]

async function branchPrefix(): Promise<string> {
  const settings = getSettings()
  if (settings.branchPrefix === 'none') return ''
  const prefix = settings.branchPrefix === 'custom' ? settings.customBranchPrefix : await githubUser()
  const clean = (prefix ?? '').trim().replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '')
  return clean ? `${clean}/` : ''
}

/** The branches (by repository) of the worktrees being made: taken, though they do not exist yet. */
const planned = new Set<string>()

/** `${prefix}${slug}`, numbered when the name is taken; `reserve` keeps it in `planned` (removed by the caller). */
async function freeBranch(root: string, slug: string, reserve = false): Promise<string> {
  const prefix = await branchPrefix()
  for (let n = 1; ; n++) {
    const name = `${prefix}${n === 1 ? slug : `${slug}-${n}`}`
    const key = `${root}\n${name}`
    // Asked again after the wait: another session may have taken it meanwhile.
    if (planned.has(key) || (await branchExists(root, name)) || planned.has(key)) continue
    if (reserve) planned.add(key)
    return name
  }
}

/** Makes an empty folder in `parent` under a free name: making it is what tells it is ours, whatever else writes there. */
function claimFolder(parent: string): string {
  mkdirSync(parent, { recursive: true })
  const shuffled = [...PLACES].sort(() => Math.random() - 0.5)
  for (let n = 1; ; n++) {
    for (const place of shuffled) {
      const name = n === 1 ? place : `${place}-${n}`
      try {
        mkdirSync(join(parent, name))
        return name
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      }
    }
  }
}

/** How long a new session waits for the remote; the fetch itself goes on behind (`fetchBase`). */
export const REMOTE_WAIT_MS = 5_000
/** A base fetched this recently is not fetched again. */
const FRESH_MS = 60_000

/** Each fetch's last run, by repository and what it fetches: running, or ended at `doneAt`. */
const fetches = new Map<string, { done: Promise<boolean>; doneAt?: number }>()

/**
 * The fetch running under `key`, or the one that ended less than a minute ago, else `run` anew. Resolves to whether
 * the remote answered; a failure is tried again next time.
 */
export function freshFetch(key: string, run: () => Promise<boolean>): Promise<boolean> {
  const last = fetches.get(key)
  if (last && (last.doneAt === undefined || Date.now() - last.doneAt < FRESH_MS)) return last.done
  const fetch: { done: Promise<boolean>; doneAt?: number } = {
    done: run().then((answered) => {
      if (answered) fetch.doneAt = Date.now()
      else if (fetches.get(key) === fetch) fetches.delete(key)
      return answered
    })
  }
  fetches.set(key, fetch)
  return fetch.done
}

/**
 * Brings a base branch up to date ahead of a new session (it creates nothing): the fetch running for it, or the one
 * that ended less than a minute ago, else a new one. Resolves to whether the remote answered; a failure is tried again.
 */
export const prepareBase = (root: string, base: string): Promise<boolean> => freshFetch(`${root}\n${base}`, () => fetchBase(root, base))

/** The worktree `createWorktree` is about to make: `cwd` is there already, empty and its own. */
export interface PlannedWorktree {
  branch: string
  base: string
  cwd: string
  /** The branch was there before: undoing the copy never deletes it. */
  existing?: true
}

/** What `createWorktree` made, and the commit it starts from. */
export interface CreatedWorktree {
  cwd: string
  worktree: Worktree
  start: { sha: string; subject: string }
  /** False: the remote failed or did not answer in time, so this is the last commit fetched. */
  remoteAnswered: boolean
  /** A branch picked up from origin only: the remote branch it was made from ("origin/<branch>"). */
  tracked?: string
}

/** A session that works in a separate copy, as messages name it. */
export interface CopySession {
  id: string
  title: string
  cwd: string
}

const realPath = (p: string) => {
  try {
    return realpathSync.native(p)
  } catch {
    return p
  }
}

/** Where a branch is checked out, in words: the project folder, a session, or the folder. */
async function whereUsed(root: string, branch: string, sessions: CopySession[]): Promise<string | undefined> {
  const found = (await listWorktrees(root).catch(() => [])).find((w) => w.branch === branch)
  if (!found) return undefined
  if (found.path === realPath(root)) return 'your project folder'
  const session = sessions.find((s) => realPath(s.cwd) === found.path)
  return session ? `the session “${session.title}”` : found.path
}

const inUse = (branch: string, where: string) => new Error(`${branch} is now open in ${where}, so this session cannot pick it up. Choose another branch.`)
const branchGone = (branch: string) => new Error(`The branch ${branch} no longer exists. Choose another branch.`)

/**
 * Picks up an existing branch in a new separate copy, as it is: no new branch, no fetch of a local one, no reset, the
 * project folder untouched. One only on origin becomes a local branch following it (`tracked`). Refused, in plain words,
 * when the branch is checked out anywhere (git refuses it too). A failure removes the folder made here, never the branch.
 * `base`: the environment's, what the work goes back to.
 */
export async function pickUpWorktree(
  project: Project,
  branch: string,
  environmentBranch: string | undefined,
  { onBranch, waitMs = REMOTE_WAIT_MS, sessions = [] }: { onBranch?: (planned: PlannedWorktree) => void; waitMs?: number; sessions?: CopySession[] } = {}
): Promise<CreatedWorktree> {
  const root = project.path
  const where = await whereUsed(root, branch, sessions)
  if (where) throw inUse(branch, where)
  const base = await worktreeBase(root, environmentBranch)
  const remoteRef = `origin/${branch}`
  const remote = await git(root, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remoteRef}^{commit}`]).then(
    () => true,
    () => false
  )
  if (!remote && !(await branchExists(root, branch))) throw branchGone(branch)
  const parent = join(workspacesDir(), project.name)
  const cwd = join(parent, claimFolder(parent))
  const planned: PlannedWorktree = { cwd, branch, base, existing: true }
  try {
    onBranch?.(planned)
    let remoteAnswered = true
    let tracked: string | undefined
    // Checked again after the wait: a local branch of that name made meanwhile is the one picked up.
    if (!(await branchExists(root, branch))) {
      let timer: NodeJS.Timeout | undefined
      remoteAnswered = await Promise.race([prepareBase(root, remoteRef), new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), waitMs)))])
      clearTimeout(timer)
      if (!(await branchExists(root, branch))) tracked = remoteRef
    }
    await addWorktree(root, cwd, branch, { track: tracked }).catch(async (err: unknown) => {
      const words = errorMessage(err)
      if (/already (checked out|used by worktree)/.test(words)) throw inUse(branch, (await whereUsed(root, branch, sessions)) ?? 'another folder')
      if (/invalid reference|not a valid|not a commit/.test(words)) throw branchGone(branch)
      throw err
    })
    const [sha, ...subject] = (await git(cwd, ['log', '-1', '--format=%h %s'])).split(' ')
    return { cwd, worktree: { branch, base, existing: true }, start: { sha, subject: subject.join(' ') }, remoteAnswered, ...(tracked && { tracked }) }
  } catch (err) {
    await undoWorktree(root, planned).catch((e: unknown) => console.warn('Could not remove an unfinished copy:', errorMessage(e)))
    throw err
  }
}

/**
 * Creates the worktree a new session works in: its own folder and branch, off its environment's branch, or off `base`
 * when the user picked one (`pickedBase`; saved with `baseChosen`). `onBranch` hears
 * the branch and folder before the remote is waited for (`waitMs` at most). A failure removes what was made here and
 * nothing else: the folder is claimed empty first, and the branch is made by itself, which fails when there is one.
 */
export async function createWorktree(
  project: Project,
  title: string | undefined,
  baseBranch: string | undefined,
  { onBranch, waitMs = REMOTE_WAIT_MS, base: picked }: { onBranch?: (planned: PlannedWorktree) => void; waitMs?: number; base?: string } = {}
): Promise<CreatedWorktree> {
  const base = picked ? await pickedBase(project.path, picked) : await worktreeBase(project.path, baseBranch)
  const fetched = prepareBase(project.path, base)
  const parent = join(workspacesDir(), project.name)
  const folder = claimFolder(parent)
  const cwd = join(parent, folder)
  const named = slugify(title ?? '')
  let branch = ''
  let branchMade = false
  try {
    branch = await freeBranch(project.path, named || folder, true)
    onBranch?.({ branch, base, cwd })
    let timer: NodeJS.Timeout | undefined
    const remoteAnswered = await Promise.race([fetched, new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), waitMs)))])
    clearTimeout(timer)
    await createBranch(project.path, branch, base)
    branchMade = true
    await addWorktree(project.path, cwd, branch)
    const [sha, ...subject] = (await git(cwd, ['log', '-1', '--format=%h %s'])).split(' ')
    const worktree: Worktree = { branch, base, autoNamed: !named, ...(picked && { baseChosen: true as const }) }
    return { cwd, worktree, start: { sha, subject: subject.join(' ') }, remoteAnswered }
  } catch (err) {
    await undoWorktree(project.path, { cwd, branch, base }).catch((e: unknown) => console.warn('Could not remove an unfinished copy:', errorMessage(e)))
    if (branchMade) await deleteUntouched(project.path, branch, base)
    throw err
  } finally {
    planned.delete(`${project.path}\n${branch}`)
  }
}

/**
 * Removes a worktree whose session never came to be, and its branch whatever the settings say. Only that worktree, on
 * that branch: anything else found there is somebody's and stays, but the empty folder claimed for it. `keepChanges`: a
 * finished copy holding changes stays too (it was left alone since, so they may be the user's).
 */
export async function undoWorktree(root: string, { cwd, branch, base, existing }: PlannedWorktree, { keepChanges = false } = {}): Promise<void> {
  const found = await worktreeAt(root, cwd)
  if (found?.branch !== branch) {
    try {
      rmdirSync(cwd)
    } catch {
      // Gone, or not empty: not ours.
    }
    return
  }
  if (keepChanges && !found.unfinished && (await worktreeDirty(cwd))) return
  // Twice: git locks the worktree it is making, and an interrupted one stays locked.
  await git(root, ['worktree', 'remove', '--force', '--force', cwd], 60_000).catch(() => {})
  rmSync(cwd, { recursive: true, force: true })
  await git(root, ['worktree', 'prune']).catch(() => {})
  // An existing branch is always "untouched" by that measure, and never ours to delete.
  if (!existing) await deleteUntouched(root, branch, base)
}

/** Deletes a branch made for a copy that is gone; one holding commits its base does not have is somebody's, and stays. */
async function deleteUntouched(root: string, branch: string, base: string): Promise<void> {
  const untouched = await git(root, ['merge-base', '--is-ancestor', branch, base]).then(
    () => true,
    () => false
  )
  if (untouched) await deleteBranch(root, branch)
}

/** Gives a generated branch the session's title once there is one. Returns the new name, or null when unchanged. */
export async function nameBranch(cwd: string, root: string, worktree: Worktree, title: string): Promise<string | null> {
  if (worktree.existing) return null
  const slug = slugify(title)
  if (!slug) return null
  const branch = await freeBranch(root, slug)
  await renameBranch(cwd, worktree.branch, branch)
  return branch
}

/**
 * Removes the worktree and, when the settings say so, the branch Renshi created (`branch`), never one checked out later
 * (`checkedOut`) nor one that was there before (`existing`).
 */
export async function disposeWorktree(root: string, cwd: string, worktree: Worktree): Promise<void> {
  await removeWorktree(root, cwd)
  if (getSettings().deleteBranches && !worktree.existing) await deleteBranch(root, worktree.branch)
}

/** One run of the setup script: the script, whether it exited with 0, its output (last part only). */
export interface SetupRun {
  script: string
  ok: boolean
  output: string
}

/**
 * Runs the project's setup script in a new worktree (the user's shell; PowerShell on Windows);
 * resolves with its combined output (last part only). `signal` stops it, everything it started included
 * (the session was deleted: its folder is going away).
 */
export async function runSetupScript(
  script: string,
  root: string,
  cwd: string,
  environmentId: string | undefined,
  signal?: AbortSignal
): Promise<{ ok: boolean; output: string }> {
  const shell = await shellScript(script)
  if (signal?.aborted) return { ok: false, output: 'Stopped.' }
  return new Promise((resolve) => {
    let output = ''
    // Its own process group off Windows, so stopping it reaches what the script started (an `npm install`).
    const child = groupSpawn(shell.command, shell.args, {
      cwd,
      windowsHide: true,
      env: agentEnv(root, environmentId, cwd)
    })
    const stop = () => {
      if (child.exitCode !== null || child.signalCode !== null) return
      killGroup(child)
    }
    const append = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-20_000)
    }
    child.stdout?.on('data', append)
    child.stderr?.on('data', append)
    const onAbort = () => {
      append(Buffer.from('\nStopped.'))
      stop()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    const timer = setTimeout(() => {
      append(Buffer.from('\nStopped after 15 minutes.'))
      stop()
    }, 15 * 60_000)
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    child.on('error', (err) => {
      done()
      resolve({ ok: false, output: err.message })
    })
    child.on('close', (code) => {
      done()
      resolve({ ok: code === 0, output: output.trim() || (code === 0 ? 'Done.' : `Exited with code ${code}.`) })
    })
  })
}
