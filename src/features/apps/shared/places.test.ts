import { describe, expect, it } from 'vitest'
import { NO_PROJECT } from '../../../shared/core/no-project'
import { appInProject, cleanView, projectsLabel, toggledProjects, viewDef, viewInProject, viewProblem } from './places'
import type { AppView } from './types'

const view = (more: Partial<AppView> = {}): AppView => ({ id: 'v', name: 'Desk', place: 'sessions', path: '/', ...more })
const repo = { path: '/shop', git: true }
const folder = { path: '/notes', git: false }
const desk = { name: 'Desk', places: ['sessions' as const], repository: true }

describe('where an app is', () => {
  it('in sessions only: the projects of its views, and only Git repositories when it needs one', () => {
    expect(appInProject({ views: [view()] }, '/shop', desk, repo)).toBe(true)
    expect(appInProject({ views: [view()] }, '/notes', desk, folder)).toBe(false)
    expect(appInProject({ views: [view()] }, NO_PROJECT, desk, undefined)).toBe(false)
    expect(appInProject({ views: [view({ projects: ['/blog'] })] }, '/shop', desk, repo)).toBe(false)
    expect(appInProject({ views: [] }, '/shop', desk, repo)).toBe(false)
  })

  it('anywhere else: in every chat, whatever its views', () => {
    expect(appInProject({ views: [] }, NO_PROJECT, {}, undefined)).toBe(true)
  })

  it('reads the one project views had before they could have several', () => {
    const old = view({ project: '/shop' })
    expect(viewInProject(old, '/shop', undefined, repo)).toBe(true)
    expect(viewInProject(old, '/blog', undefined, undefined)).toBe(false)
    expect(cleanView(old)).toEqual(view({ projects: ['/shop'] }))
    expect(cleanView({ ...old, place: 'sidebar' })).toEqual(view({ place: 'sidebar' }))
  })
})

describe('what main refuses of a view', () => {
  const problem = (asked: AppView, before?: AppView) => viewProblem(asked, before, desk, (path) => [repo, folder].find((p) => p.path === path))

  it('a place or a project its app does not allow, and none at all', () => {
    expect(problem(view())).toBeUndefined()
    expect(problem(view({ projects: ['/shop'] }))).toBeUndefined()
    expect(problem(view({ place: 'sidebar' }))).toBe('Desk only shows in sessions.')
    expect(problem(view({ projects: ['/notes'] }))).toBe('Desk needs a Git repository: /notes is not one.')
    expect(problem(view({ projects: [] }))).toBe('Choose at least one project.')
    expect(problem(view({ place: 'dock' as never }))).toBe('Not a place for a view: "dock".')
  })

  it('but never what the view already had: it can still be renamed', () => {
    const before = view({ place: 'sidebar' })
    expect(problem({ ...before, name: 'New' }, before)).toBeUndefined()
    const there = view({ projects: ['/notes'] })
    expect(problem({ ...there, name: 'New' }, there)).toBeUndefined()
  })
})

describe('the projects menu', () => {
  it('unticks from all projects, and keeps the last one', () => {
    expect(toggledProjects(undefined, '/a', ['/a', '/b', '/c'])).toEqual(['/b', '/c'])
    expect(toggledProjects(['/b'], '/a', ['/a', '/b'])).toEqual(['/b', '/a'])
    expect(toggledProjects(['/b'], '/b', ['/a', '/b'])).toEqual(['/b'])
  })

  it('says the projects in a few words', () => {
    const known = [{ path: '/w/a', name: 'acme-shop' }]
    expect(projectsLabel(undefined, known)).toBe('All projects')
    expect(projectsLabel(['/w/a', '/w/help-centre'], known)).toBe('acme-shop and help-centre')
    expect(projectsLabel(['1', '2', '3'], known)).toBe('3 projects')
  })
})

it("finds a view's declaration by its page, its query aside", () => {
  const views = [{ name: 'A', path: '/', icon: 'bug' }, { name: 'B', path: '/b?tab=1' }]
  expect(viewDef({ views }, '/b?tab=2')?.name).toBe('B')
  expect(viewDef({ views }, '/c')).toBeUndefined()
})
