import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '../../../../shared/core/projects'
import type { AppObject } from '../../shared'
import { likelyFirst, rememberStartProject } from './start-session'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) })
beforeEach(() => store.clear())

const project = (path: string) => ({ path, name: path, addedAt: 0 }) as Project
const projects = ['/a', '/b', '/c'].map(project)
const source = { kind: 'installation', installationId: 'lin' } as const
const issue = (key: string) => ({ key, title: key, source }) as AppObject
const session = (project: string, createdAt: number, keys: string[] = []) => ({
  project,
  createdAt,
  appItems: keys.map((key) => ({ key, from: ['installation:lin'] }))
})

describe('likelyFirst', () => {
  const paths = (list: Project[]) => list.map((p) => p.path)

  it('keeps the order when nothing points anywhere', () => {
    expect(paths(likelyFirst(projects, [issue('ENG-1')], [], undefined))).toEqual(['/a', '/b', '/c'])
  })

  it('puts first where the items were worked on last, most of them', () => {
    const sessions = [session('/b', 1, ['ENG-1']), session('/c', 2, ['ENG-1']), session('/b', 3, ['ENG-2'])]
    expect(paths(likelyFirst(projects, [issue('ENG-1')], sessions, '/a'))).toEqual(['/c', '/a', '/b'])
    expect(paths(likelyFirst(projects, [issue('ENG-1'), issue('ENG-2')], sessions, '/a'))).toEqual(['/c', '/a', '/b'])
  })

  it('else the session on screen’s project, else the last pick for the same key prefix, then the same app', () => {
    expect(paths(likelyFirst(projects, [issue('ENG-1')], [], '/b'))).toEqual(['/b', '/a', '/c'])
    rememberStartProject([issue('ENG-9')], '/c')
    expect(paths(likelyFirst(projects, [issue('ENG-1')], [], undefined))).toEqual(['/c', '/a', '/b'])
    rememberStartProject([issue('OPS-1')], '/b')
    expect(paths(likelyFirst(projects, [issue('ENG-1')], [], undefined))).toEqual(['/c', '/a', '/b'])
    expect(paths(likelyFirst(projects, [issue('WEB-1')], [], undefined))).toEqual(['/b', '/a', '/c'])
  })
})
