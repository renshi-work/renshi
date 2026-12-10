import { useEffect, useState } from 'react'
import { projectsClient } from '@/lib/clients'

export interface ProjectBranches {
  /** The branch checked out in the project's own folder now (what "Current branch" works on). */
  current?: string
  /** What a new branch would start from: the environment's branch, else the remote's default ("origin/" left out). */
  base?: string
}

/** Window focus asks again at most this often (each ask runs git). */
const REFRESH_MS = 10_000

/**
 * The two branches the folder choice names, for a git project (nothing otherwise). Asked again when the window
 * regains focus (at most every 10 s), since the user may switch branches in their own folder meanwhile.
 */
export function useProjectBranches(path: string | undefined, git: boolean, environmentBranch?: string): ProjectBranches {
  const [branches, setBranches] = useState<ProjectBranches & { key?: string }>({})
  const key = git && path ? `${path}\n${environmentBranch ?? ''}` : undefined
  useEffect(() => {
    if (!key || !path) return
    let live = true
    let loaded = 0
    const load = () => {
      loaded = Date.now()
      // A project removed meanwhile, or git failing: the names stay as they were.
      Promise.all([projectsClient.checkedOut(path), projectsClient.defaultBase(path, environmentBranch)]).then(
        ([current, base]) => {
          if (live) setBranches({ key, current: current ?? undefined, base: base?.replace(/^origin\//, '') || undefined })
        },
        () => {}
      )
    }
    const onFocus = () => {
      if (Date.now() - loaded >= REFRESH_MS) load()
    }
    load()
    window.addEventListener('focus', onFocus)
    return () => {
      live = false
      window.removeEventListener('focus', onFocus)
    }
  }, [key, path, environmentBranch])
  return branches.key === key ? { current: branches.current, base: branches.base } : {}
}
