import { describe, expect, it, vi } from 'vitest'
import { NavigationType } from 'react-router'
import type { AppInstallation, AppView } from '../../shared'
import { ViewHistory, forgetSessionViews, movedViewOrder, placedViews, unavailableViews, viewHistory, viewPath, viewSlot } from './app-views'

const view = (id: string, place: AppView['place'], project?: string): AppView => ({ id, name: id, place, project, path: '/' })
const installation = (id: string, views: AppView[]): AppInstallation => ({ id, app: 'vqa/linear', name: id, createdAt: 0, views })

describe('ViewHistory', () => {
  it('follows the router: pushes cut the forward pages, a pop moves within them', () => {
    const history = new ViewHistory('/issues')
    history.visit('default', NavigationType.Pop, '/issues')
    history.visit('a', NavigationType.Push, '/issues/ENG-1')
    history.visit('b', NavigationType.Push, '/issues/ENG-2')
    expect(history.snapshot()).toEqual({ path: '/issues/ENG-2', back: true, forward: false })
    history.visit('a', NavigationType.Pop, '/issues/ENG-1')
    expect(history.snapshot()).toEqual({ path: '/issues/ENG-1', back: true, forward: true })
    history.visit('c', NavigationType.Push, '/settings')
    expect(history.snapshot()).toEqual({ path: '/settings', back: true, forward: false })
    // The next router of the view starts on the same entries.
    expect(history.initial()).toEqual({
      initialEntries: [
        { pathname: '/issues', search: '', key: 'default' },
        { pathname: '/issues/ENG-1', search: '', key: 'a' },
        { pathname: '/settings', search: '', key: 'c' }
      ],
      initialIndex: 2
    })
  })

  it('takes a replace right as a page opens for a redirect, so Home knows it is there; a later one is the app’s own', () => {
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const history = new ViewHistory('/')
    history.visit('default', NavigationType.Pop, '/')
    now = 100
    history.visit('r1', NavigationType.Replace, '/issues') // a replace gets a new key in the router
    expect(history.shows('/')).toBe(true)
    now = 2000
    history.visit('r2', NavigationType.Replace, '/issues?tab=assigned')
    expect(history.shows('/')).toBe(false)
    expect(history.shows('/issues?tab=assigned')).toBe(true)
    vi.restoreAllMocks()
  })

  it('says whether the mouse’s Back or Forward can go, as the row’s buttons', () => {
    const history = new ViewHistory('/issues')
    expect([history.canGo(-1), history.canGo(1)]).toEqual([false, false])
    history.visit('a', NavigationType.Push, '/issues/ENG-1')
    expect([history.canGo(-1), history.canGo(1)]).toEqual([true, false])
    history.visit('default', NavigationType.Pop, '/issues')
    expect([history.canGo(-1), history.canGo(1)]).toEqual([false, true])
  })

  it('goes to a path on the live router, or starts over there without one', () => {
    const history = new ViewHistory('/a')
    const navigate = vi.fn()
    const detach = history.attach(navigate)
    history.goTo('/b')
    expect(navigate).toHaveBeenCalledWith('/b')
    detach()
    history.goTo('/c')
    expect(history.snapshot()).toEqual({ path: '/c', back: false, forward: false })
  })

  it('reopens at a page for the next router, even with the last one still attached, Back going to where it was', () => {
    const history = new ViewHistory('/')
    history.visit('default', NavigationType.Pop, '/')
    history.visit('a', NavigationType.Push, '/settings/m/1')
    const navigate = vi.fn()
    history.attach(navigate)
    history.reopen('/settings/m/2')
    expect(navigate).not.toHaveBeenCalled()
    expect(history.snapshot()).toEqual({ path: '/settings/m/2', back: true, forward: false })
    const { initialEntries, initialIndex } = history.initial()
    expect(initialEntries.map((e) => (e as { pathname: string }).pathname)).toEqual(['/', '/settings/m/1', '/settings/m/2'])
    expect(initialIndex).toBe(2)
    history.reopen('/settings/m/2')
    expect(history.initial().initialEntries).toHaveLength(3)
  })
})

describe('view order and places', () => {
  const settings = {
    apps: [installation('Linear', [view('l1', 'sidebar'), view('l2', 'sessions', '/shop')]), installation('Jira', [view('j1', 'sidebar'), view('j2', 'sessions')])],
    viewOrder: ['j1']
  }

  it('lists a place’s views in the user’s order, then by installation; sessions get their project’s and every session’s', () => {
    const inSession = (project: string) => placedViews(settings, { project, known: undefined, manifest: () => undefined }).map((v) => v.view.id)
    expect(placedViews(settings).map((v) => v.view.id)).toEqual(['j1', 'l1'])
    expect(inSession('/shop')).toEqual(['l2', 'j2'])
    expect(inSession('/blog')).toEqual(['j2'])
  })

  it('a view of an app made for Git: in "All projects" only the Git ones, elsewhere said unavailable; a project chosen is in, Git or not', () => {
    const testing = (v: AppView) => ({ apps: [{ ...installation('Testing', [v]), app: 'vqa/testing' }, installation('Jira', [view('j2', 'sessions')])], viewOrder: [] })
    const at = (apps: ReturnType<typeof testing>, project: string, git: boolean) => {
      const session = { project, known: { path: project, name: project, addedAt: 0, git }, manifest: (app: string) => (app === 'vqa/testing' ? { name: 'Testing', repository: true } : undefined) }
      return [placedViews(apps, session).map((v) => v.view.id), unavailableViews(apps, session).map((v) => `${v.view.id}: ${v.why}`)]
    }
    const everywhere = testing(view('t1', 'sessions'))
    expect(at(everywhere, '/shop', true)).toEqual([['t1', 'j2'], []])
    expect(at(everywhere, '/notes', false)).toEqual([['j2'], ['t1: Not a Git repository: add it to this project in the app’s Views']])
    const chosen = testing(view('t1', 'sessions', '/notes'))
    expect(at(chosen, '/notes', false)).toEqual([['t1', 'j2'], []])
    expect(at(chosen, '/blog', false)).toEqual([['j2'], []])
  })

  it('moves a dragged view before or after another', () => {
    expect(movedViewOrder(settings, 'l1', 'j1', 'before')).toEqual(['l1', 'j1', 'l2', 'j2'])
    expect(movedViewOrder(settings, 'j1', 'l2', 'after')).toEqual(['l1', 'l2', 'j1', 'j2'])
    expect(movedViewOrder(settings, 'j1', 'gone', 'after')).toEqual(['l1', 'l2', 'j2'])
  })
})

describe('one view in several sessions', () => {
  it('keeps a page per session, until that session is deleted', () => {
    const tab = view('l2', 'sessions')
    for (const session of ['s1', 's2']) viewHistory(viewSlot(tab, session), '/').goTo(`/runs/${session}`)
    expect(viewPath(viewSlot(tab, 's1'), '/')).toBe('/runs/s1')
    forgetSessionViews('s1')
    expect(viewPath(viewSlot(tab, 's1'), '/')).toBe('/')
    expect(viewPath(viewSlot(tab, 's2'), '/')).toBe('/runs/s2')
    expect(viewSlot(tab)).toBe('l2')
  })
})
