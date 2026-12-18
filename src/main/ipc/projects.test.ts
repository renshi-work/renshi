import { describe, expect, it, vi } from 'vitest'
import type { Project } from '../../shared/core/projects'
import { projectsHandlers, type ProjectsHandlersDeps } from './projects'

const project = (path: string, git: boolean) => ({ path, name: path.split('/').pop(), git }) as Project
const PROJECTS = [project('/code/shop', true), project('/code/notes', false)]

function handlersWith(patch: Partial<ProjectsHandlersDeps> = {}) {
  const deps: ProjectsHandlersDeps = {
    list: () => PROJECTS,
    add: vi.fn(async (path: string) => project(path, true)),
    clone: vi.fn(async (_repo: string, dir: string) => project(`${dir}/repo`, true)),
    remove: vi.fn(async () => {}),
    project: (path) => PROJECTS.find((p) => p.path === path),
    openPath: vi.fn(async () => ''),
    git: {
      defaultBase: vi.fn(async () => 'origin/main'),
      checkedOut: vi.fn(() => undefined),
      hasCommits: vi.fn(async () => true),
      branches: vi.fn(async () => ['main']),
      branchList: vi.fn(async () => [{ name: 'main', local: true, remote: true }]),
      fetchBranches: vi.fn(async () => true)
    },
    githubRepos: async () => ({ repos: [] }),
    githubUser: async () => 'octo',
    signInGithub: vi.fn(async () => {}),
    track: vi.fn(),
    ...patch
  }
  return { handlers: projectsHandlers(deps), deps }
}

describe('projectsHandlers', () => {
  it('counts each way a project is added', async () => {
    const { handlers, deps } = handlersWith()
    await handlers.add('/code/shop')
    await handlers.clone('acme/shop', '/code')
    expect(vi.mocked(deps.track).mock.calls).toEqual([
      ['project_added', { source: 'folder' }],
      ['project_added', { source: 'github' }]
    ])
  })

  it('asks git only about git projects the app knows', async () => {
    const { handlers, deps } = handlersWith()
    expect(await handlers.defaultBase('/code/shop', 'develop')).toBe('origin/main')
    expect(deps.git.defaultBase).toHaveBeenCalledWith('/code/shop', 'develop')
    for (const path of ['/code/notes', '/elsewhere']) {
      expect(await handlers.defaultBase(path)).toBeNull()
      expect(await handlers.checkedOut(path)).toBeNull()
      expect(await handlers.hasCommits(path)).toBe(false)
      expect(await handlers.branches(path)).toEqual([])
      expect(await handlers.branchList(path)).toEqual([])
      expect(await handlers.fetchBranches(path)).toBe(false)
    }
    expect(deps.git.branchList).not.toHaveBeenCalled()
    expect(deps.git.fetchBranches).not.toHaveBeenCalled()
    expect(await handlers.branchList('/code/shop')).toEqual([{ name: 'main', local: true, remote: true }])
    expect(deps.git.defaultBase).toHaveBeenCalledTimes(1)
    expect(deps.git.branches).not.toHaveBeenCalled()
    expect(await handlers.checkedOut('/code/shop')).toBeNull()
  })

  it("opens only a project's folder, and says why the OS could not", async () => {
    const { handlers, deps } = handlersWith()
    await expect(handlers.reveal('/etc')).rejects.toThrow('Unknown project.')
    expect(deps.openPath).not.toHaveBeenCalled()
    vi.mocked(deps.openPath).mockResolvedValueOnce('The folder is gone.')
    await expect(handlers.reveal('/code/shop')).rejects.toThrow('The folder is gone.')
  })
})
