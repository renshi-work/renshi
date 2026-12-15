import { describe, expect, it } from 'vitest'
import type { Project } from '../../../shared/core/projects'
import type { ChatMeta } from '../../../shared/core/sessions'
import { NO_PROJECT } from '../../../shared/core/no-project'
import { projectMenuOrder, projectsNeedingYou, showsNoProject } from './project-menu'

const project = (name: string, addedAt: number): Project => ({ path: `/work/${name}`, name, addedAt, git: true })
const PROJECTS = [project('web-shop', 1), project('mobile-api', 2), project('odoo', 3), project('crm', 4)]
const SESSIONS = [
  { project: '/work/web-shop', updatedAt: 10 },
  { project: '/work/odoo', updatedAt: 30 },
  { project: '/work/gone', updatedAt: 40 }
]
const names = (list: Project[]) => list.map((p) => p.name)

describe('projectMenuOrder', () => {
  it('lists the most recently used first, then the others newest added first, and skips folders that are no longer projects', () => {
    expect(names(projectMenuOrder(PROJECTS, SESSIONS, {}))).toEqual(['odoo', 'web-shop', 'crm', 'mobile-api'])
  })

  it('puts pinned projects first, in the same order', () => {
    const settings = { '/work/mobile-api': { pinned: true }, '/work/web-shop': { pinned: true } }
    expect(names(projectMenuOrder(PROJECTS, SESSIONS, settings))).toEqual(['web-shop', 'mobile-api', 'odoo', 'crm'])
  })

  it('filters on the name or the folder, ignoring case', () => {
    expect(names(projectMenuOrder(PROJECTS, SESSIONS, {}, ' MOB '))).toEqual(['mobile-api'])
    const renamed = [{ ...PROJECTS[0], name: 'Shop' }]
    expect(names(projectMenuOrder(renamed, [], {}, 'web'))).toEqual(['Shop'])
    expect(projectMenuOrder(PROJECTS, SESSIONS, {}, 'work')).toEqual([])
  })
})

describe('showsNoProject', () => {
  const withApp = [...SESSIONS, { project: NO_PROJECT, updatedAt: 50 }]
  it('only while a session is in No project, never among the projects (it is its own last row)', () => {
    expect(showsNoProject(SESSIONS)).toBe(false)
    expect(showsNoProject(withApp)).toBe(true)
    expect(names(projectMenuOrder(PROJECTS, withApp, {}))).toEqual(['odoo', 'web-shop', 'crm', 'mobile-api'])
  })
  it('a query keeps it when its name holds it', () => {
    expect(showsNoProject(withApp, 'NO')).toBe(true)
    expect(showsNoProject(withApp, 'odoo')).toBe(false)
  })
})

describe('projectsNeedingYou', () => {
  it('names the projects with an open chat waiting for an approval or an answer, or stopped with an error', () => {
    const chat = (patch: Partial<ChatMeta> = {}) => ({ status: 'idle', ...patch }) as ChatMeta
    const sessions = [
      { project: '/a', chats: [chat(), chat({ waiting: true, waitingFor: 'approval' })] },
      { project: '/b', chats: [chat({ status: 'running' }), chat({ status: 'error', closedAt: 1 })] },
      { project: '/c', chats: [chat({ waiting: true, waitingFor: 'question' })] },
      { project: '/d', chats: [chat({ status: 'error' })] }
    ]
    expect([...projectsNeedingYou(sessions)].sort()).toEqual(['/a', '/c', '/d'])
  })
})
