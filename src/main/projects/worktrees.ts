import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Project } from '../../shared/core/projects'
import type { Worktree } from '../../shared/core/sessions'
import {
  addWorktree,
  branchExists,
  deleteBranch,
  fetchBase,
  githubUser,
  removeWorktree,
  renameBranch,
  slugify,
  worktreeBase
} from '../platform/git'
import { groupSpawn, killGroup, shellScript } from '../platform'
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

/** `${prefix}${slug}`, numbered when the name is taken. */
async function freeBranch(root: string, slug: string): Promise<string> {
  const prefix = await branchPrefix()
  for (let n = 1; ; n++) {
    const name = `${prefix}${n === 1 ? slug : `${slug}-${n}`}`
    if (!(await branchExists(root, name))) return name
  }
}

function freeFolder(parent: string): string {
  const shuffled = [...PLACES].sort(() => Math.random() - 0.5)
  for (let n = 1; ; n++) {
    for (const place of shuffled) {
      const name = n === 1 ? place : `${place}-${n}`
      if (!existsSync(join(parent, name))) return name
    }
  }
}

/** Creates the worktree a new session works in: its own folder and branch, off its environment's branch. */
export async function createWorktree(
  project: Project,
  title: string | undefined,
  baseBranch: string | undefined
): Promise<{ cwd: string; worktree: Worktree }> {
  const base = await worktreeBase(project.path, baseBranch)
  await fetchBase(project.path, base)
  const parent = join(workspacesDir(), project.name)
  mkdirSync(parent, { recursive: true })
  const folder = freeFolder(parent)
  const named = slugify(title ?? '')
  const branch = await freeBranch(project.path, named || folder)
  const cwd = join(parent, folder)
  await addWorktree(project.path, cwd, branch, base)
  return { cwd, worktree: { branch, base, autoNamed: !named } }
}

/** Gives a generated branch the session's title once there is one. Returns the new name, or null when unchanged. */
export async function nameBranch(cwd: string, root: string, worktree: Worktree, title: string): Promise<string | null> {
  const slug = slugify(title)
  if (!slug) return null
  const branch = await freeBranch(root, slug)
  await renameBranch(cwd, worktree.branch, branch)
  return branch
}

/** Removes the worktree and, when the settings say so, the branch Renshi created (`branch`), never one checked out later (`checkedOut`). */
export async function disposeWorktree(root: string, cwd: string, worktree: Worktree): Promise<void> {
  await removeWorktree(root, cwd)
  if (getSettings().deleteBranches) await deleteBranch(root, worktree.branch)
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
