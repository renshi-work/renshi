import { describe, expect, it, vi } from 'vitest'
import type { AppInstallation, AppManifest, AppView } from '../../shared'
import type { Project } from '../../../../shared/core/projects'
import type { ViewSession } from './app-views'

vi.mock('@/hooks/use-settings', () => ({ readSettings: () => ({ apps: [] }) }))
vi.mock('../use-apps', () => ({ appManifest: () => undefined }))
vi.mock('../pages/app-pages', () => ({ viewPill: (id: string) => `app:${id}` }))
const { leavingViews, moveWords } = await import('./draft-move')

const project = (name: string, git = true): Project => ({ path: `/${name}`, name, addedAt: 0, git })
const projects = [project('harbour-ops'), project('gate-controller'), project('tide-tables', false), project('pilot-roster')]
const view = (id: string, more: Partial<AppView> = {}): AppView => ({ id, name: id, place: 'sessions', path: '/', ...more })
const linear: AppInstallation = { id: 'l', app: 'vqa/linear', name: 'Linear', createdAt: 0, views: [view('Linear', { projects: ['/harbour-ops'] })] }
const github: AppInstallation = { id: 'g', app: 'vqa/github', name: 'GitHub', createdAt: 0, views: [view('Pull requests'), view('Sidebar', { place: 'sidebar' })] }
const manifests: Record<string, Partial<AppManifest>> = { 'vqa/github': { repository: true } }
const to = (name: string): ViewSession => ({ project: `/${name}`, known: projects.find((p) => p.name === name), manifest: (app) => manifests[app] as AppManifest | undefined })
const leaving = (open: string[], where: string, apps = [linear, github]) => leavingViews({ apps }, open, to(where), projects).map(({ view, why }) => [view.name, why])

describe('the views the new session page would close in another project', () => {
  it('are its open views that project does not show, in the pills\' order, each with why', () => {
    expect(leaving(['app:Pull requests', 'browser:b1', 'app:Linear', 'tab:files'], 'tide-tables')).toEqual([
      ['Pull requests', 'GitHub is made for Git repositories, and tide-tables isn’t one'],
      ['Linear', 'Shown only in harbour-ops’s sessions']
    ])
  })

  it('leave out what is shown there, and what is not open', () => {
    expect(leaving(['app:Pull requests', 'app:Linear'], 'gate-controller')).toEqual([['Linear', 'Shown only in harbour-ops’s sessions']])
    expect(leaving(['app:Pull requests'], 'gate-controller')).toEqual([])
    expect(leaving([], 'tide-tables')).toEqual([])
    // A view added to the project since is in.
    const added = { ...linear, views: [view('Linear', { projects: ['/harbour-ops', '/gate-controller'] })] }
    expect(leaving(['app:Linear'], 'gate-controller', [added])).toEqual([])
  })

  it('name the projects a view is in, two at most', () => {
    const two = { ...linear, views: [view('Linear', { projects: ['/harbour-ops', '/pilot-roster'] })] }
    const three = { ...linear, views: [view('Linear', { projects: ['/harbour-ops', '/pilot-roster', '/tide-tables'] })] }
    expect(leaving(['app:Linear'], 'gate-controller', [two])).toEqual([['Linear', 'Shown only in harbour-ops and pilot-roster’s sessions']])
    expect(leaving(['app:Linear'], 'gate-controller', [three])).toEqual([['Linear', 'Shown only in the sessions of 3 projects']])
  })
})

describe('the move dialog\'s words', () => {
  it('name the one view, or count them, and the browsers that stay', () => {
    expect(moveWords({ project: 'gate-controller', views: ['Linear'], closing: ['Linear'], browsers: ['Tidemail'] })).toEqual({
      title: 'Linear isn’t in gate-controller',
      description: 'A view placed elsewhere closes when the page moves to gate-controller. Add it to gate-controller to keep it open; the Tidemail browser stays open either way.',
      confirm: 'Move and close Linear'
    })
    const two = moveWords({ project: 'tide-tables', views: ['Linear', 'Pull requests'], closing: ['Linear', 'Pull requests'], browsers: ['Tidemail', 'Quayside Wiki'] })
    expect(two.title).toBe('2 views aren’t in tide-tables')
    expect(two.description).toContain('; the Tidemail and Quayside Wiki browsers stay open either way.')
    expect(two.confirm).toBe('Move and close 2 views')
    expect(moveWords({ project: 'tide-tables', views: ['Linear'], closing: ['Linear'], browsers: [] }).description).toMatch(/keep it open\.$/)
  })

  it('say nothing closes once every view was added', () => {
    expect(moveWords({ project: 'gate-controller', views: ['Linear'], closing: [], browsers: ['Tidemail'] })).toEqual({
      title: 'Linear isn’t in gate-controller',
      description: 'Nothing closes: the move keeps every view open.',
      confirm: 'Move to gate-controller'
    })
    expect(moveWords({ project: 'tide-tables', views: ['Linear', 'Pull requests'], closing: ['Pull requests'], browsers: [] }).confirm).toBe('Move and close Pull requests')
  })
})
