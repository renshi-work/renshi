import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NavigationType } from 'react-router'
import type { AppInstallation, AppListing, AppView } from '../../shared'

/** Main as the store hears it: the settings and the apps it gives, and the events it sends (`emit('apps.openPages', …)`). */
const main = vi.hoisted(() => {
  const heard = new Map<string, ((event: never) => void)[]>()
  const on = (contract: string) => (event: string, cb: (event: never) => void) => {
    const name = `${contract}.${event}`
    heard.set(name, [...(heard.get(name) ?? []), cb])
    return () => {}
  }
  const state = { settings: { apps: [] as unknown[] }, apps: [] as unknown[] }
  const api = {
    settings: { get: () => Promise.resolve(state.settings), on: on('settings') },
    sessions: { on: on('sessions') },
    apps: { on: on('apps'), list: vi.fn(() => Promise.resolve(state.apps)), repositories: () => Promise.resolve([]) }
  }
  Object.assign(globalThis, { window: { api, addEventListener: () => {} } })
  return { state, api, emit: (name: string, event: unknown) => heard.get(name)?.forEach((cb) => cb(event as never)) }
})

import { settingsLoaded } from '@/hooks/use-settings'
import { enterFullScreen, leaveFullScreen } from '@/workspace/full-screen'
import { dispatchPills, readPills, type PillKey } from '@/workspace/pills'
import type { BrowserId, ChatId } from '../../../../shared/core/ids'
import { pageTitle, setPageMissing, setPageTitle, viewHistory, viewPath, viewSlot } from '../views/app-views'
import { appPageAdded, appPagePill, appPages, appPageState, dropAppPage, openAbsentAppPage, openAppPages, openTakenOverPage, pageInstallation, shownAppPage } from './app-pages'

const view = (id: string, path: string): AppView => ({ id, name: id, place: 'sessions', path })
const installation = (id: string, app: string, views: AppView[] = [], keyValues?: Record<string, string>): AppInstallation => ({ id, app, name: id, createdAt: 0, views, keyValues })
const LINEAR = installation('linear', 'vqa/linear', [view('mine', '/issues')])
const BOARDS = installation('boards', 'you/boards', [], { SITE: 'https://dev.azure.com/acme' })
const listing = (id: string, pages: AppListing['manifest']['pages']) => ({ id, manifest: { id, name: id, pages } })

const install = (...apps: AppInstallation[]) => {
  main.state.settings = { apps }
  main.emit('settings.changed', { settings: main.state.settings })
}

/** Each test in a session of its own: the stores last for the launch. */
let session = 0
let s = ''
const open = (path: string, by: 'user' | 'agent' = 'user', rest: { url?: string; name?: string; installationId?: string } = {}) => openAppPages(s, [{ installationId: 'linear', path, ...rest }], by)
const paths = () => appPages(s).map((p) => p.path)
const last = () => appPages(s).at(-1)!
const state = () => appPageState(last(), last().installationId === 'boards' ? BOARDS : LINEAR)
/** The page a slot's frame is on now. */
const goes = (slot: string, start: string, path: string) => viewHistory(slot, start).visit(crypto.randomUUID(), NavigationType.Push, path)

beforeAll(async () => {
  main.state.apps = [
    listing('vqa/linear', [{ name: 'Issue', path: '/issues/:key', url: 'https://linear.app/*/issue/:key/*' }]),
    listing('you/boards', [{ name: 'Work item', path: '/items/:id', url: '{{SITE}}/_workitems/edit/:id' }])
  ]
  await settingsLoaded()
})
beforeEach(() => {
  s = `s${++session}`
  install(LINEAR, BOARDS)
})

describe('opening app pages', () => {
  it('reads the apps itself when nothing did yet, then opens at once', async () => {
    open('/issues/ENG-1')
    expect(paths()).toEqual([])
    await vi.waitFor(() => expect(paths()).toEqual(['/issues/ENG-1']))
    open('/issues/ENG-2')
    expect(paths()).toEqual(['/issues/ENG-1', '/issues/ENG-2'])
    expect(main.api.apps.list).toHaveBeenCalledTimes(1)
  })

  it('gives each page a pill, the first one asked for shown', () => {
    openAppPages(s, ['/issues/ENG-1', '/issues/ENG-2', '/issues/ENG-3'].map((path) => ({ installationId: 'linear', path })), 'user')
    const keys = appPages(s).map((p) => appPagePill(p.id))
    expect(readPills(s)).toMatchObject({ order: keys, shown: keys[0], hidden: false })
  })

  it('shows an item already open, whoever opened it and whatever its query, never twice', () => {
    open('/issues/ENG-1')
    open('/issues/ENG-2')
    openAppPages(s, [{ installationId: 'linear', path: '/issues/ENG-1?comment=3' }, { installationId: 'linear', path: '/issues/ENG-3' }], 'agent')
    expect(paths()).toEqual(['/issues/ENG-1', '/issues/ENG-2', '/issues/ENG-3'])
    expect(readPills(s).shown).toBe(appPagePill(appPages(s)[0].id))
    // The same one twice in one request.
    openAppPages(s, [{ installationId: 'linear', path: '/issues/ENG-4' }, { installationId: 'linear', path: '/issues/ENG-4' }], 'user')
    expect(appPages(s)).toHaveLength(4)
  })

  it('goes by where a tab is now, not where it opened', () => {
    open('/issues/ENG-1')
    const first = last()
    goes(first.id, first.path, '/issues/ENG-2')
    open('/issues/ENG-2')
    expect(paths()).toEqual(['/issues/ENG-1'])
    open('/issues/ENG-1')
    expect(paths()).toEqual(['/issues/ENG-1', '/issues/ENG-1'])
  })

  it('shows the view whose pill is on the item; not one whose pill is closed', () => {
    const mine = view(crypto.randomUUID(), '/issues/ENG-9')
    install({ ...LINEAR, views: [mine] }, BOARDS)
    const pill: PillKey = `app:${mine.id}`
    dispatchPills(s, { type: 'open', key: pill })
    dispatchPills(s, { type: 'open', key: 'tab:files' })
    open('/issues/ENG-9')
    expect(paths()).toEqual([])
    expect(readPills(s).shown).toBe(pill)
    goes(viewSlot(mine, s), mine.path, '/issues')
    open('/issues/ENG-9')
    expect(paths()).toEqual(['/issues/ENG-9'])
    goes(viewSlot(mine, s), mine.path, '/issues/ENG-8')
    dispatchPills(s, { type: 'close', key: pill })
    open('/issues/ENG-8')
    expect(paths()).toEqual(['/issues/ENG-9', '/issues/ENG-8'])
  })

  it('tells installations apart, and leaves out an app no longer installed', () => {
    const second = installation('linear-2', 'vqa/linear')
    install(LINEAR, second)
    open('/issues/ENG-1')
    open('/issues/ENG-1', 'user', { installationId: 'linear-2' })
    open('/issues/ENG-1', 'user', { installationId: 'gone' })
    expect(appPages(s).map((p) => p.installationId)).toEqual(['linear', 'linear-2'])
  })

  it('by the agent in a session off screen: its tab is there, in front, when the user comes', () => {
    main.emit('apps.openPages', { sessionId: s, pages: [{ installationId: 'linear', path: '/issues/ENG-1' }] })
    expect(readPills(s)).toMatchObject({ shown: appPagePill(last().id), hidden: false })
  })

  it('by the agent while the user hid the workspace: it stays hidden, the new pill there when it shows', () => {
    open('/issues/ENG-1')
    dispatchPills(s, { type: 'hide' })
    open('/issues/ENG-2', 'agent')
    expect(readPills(s)).toMatchObject({ order: appPages(s).map((p) => appPagePill(p.id)), shown: appPagePill(last().id), hidden: true, userHid: true })
  })

  it('by the agent in the browser’s full screen: it joins the pills, not shown', () => {
    dispatchPills(s, { type: 'open', key: 'browser:b1' })
    enterFullScreen({ sessionId: s, browserId: 'b1' as BrowserId, chatId: 'c1' as ChatId })
    open('/issues/ENG-1', 'agent')
    leaveFullScreen()
    expect(readPills(s)).toMatchObject({ order: ['browser:b1', appPagePill(last().id)], shown: 'browser:b1', hidden: false })
  })
})

describe('what a tab says of its page', () => {
  it('is named by the page’s title, else what opened it, else the item, else the app', () => {
    open('/issues/ENG-1', 'user', { name: ' The login bug ' })
    expect(state().name).toBe('The login bug')
    setPageTitle(last().id, 'ENG-1 Login fails')
    expect(state().name).toBe('ENG-1 Login fails')
    // Moved on to another item: the words that opened the first one are not its name.
    setPageTitle(last().id, undefined)
    goes(last().id, last().path, '/issues/ENG-2')
    expect(state().name).toBe('ENG-2')
    goes(last().id, last().path, '/issues')
    expect(state().name).toBe('linear')
  })

  it('never keeps the last item’s title on a page that gives none', () => {
    open('/issues/ENG-1', 'user', { name: 'The login bug' })
    const { id, path } = last()
    setPageTitle(id, 'ENG-1 Login fails')
    goes(id, path, '/issues/ENG-1?comment=3')
    expect(state().name).toBe('ENG-1 Login fails')
    goes(id, path, '/issues/ENG-2')
    expect(state().name).toBe('ENG-2')
    expect(shownAppPage(s, appPagePill(id))).not.toHaveProperty('title')
    // The same words said again, by the page there now.
    setPageTitle(id, 'ENG-1 Login fails')
    expect(state().name).toBe('ENG-1 Login fails')
  })

  it('a missing item keeps what opened it as its name, never a title left from before', () => {
    open('/issues/ENG-1', 'user', { name: 'The login bug' })
    setPageTitle(last().id, 'ENG-7 Another')
    setPageMissing(last().id, true)
    expect(state()).toMatchObject({ name: 'The login bug', missing: true })
    expect(shownAppPage(s, appPagePill(last().id))).toBeNull()
  })

  it('knows its address: the one it opened with while on that item, else its app’s pattern filled in', () => {
    open('/issues/ENG-1', 'user', { url: 'https://linear.app/acme/issue/ENG-1' })
    expect(state().url).toBe('https://linear.app/acme/issue/ENG-1')
    goes(last().id, last().path, '/issues/ENG-2')
    expect(state().url).toBeUndefined()
    open('/items/7', 'user', { installationId: 'boards' })
    expect(state().url).toBe('https://dev.azure.com/acme/_workitems/edit/7')
  })

  it('is what “this one” means, as a view’s pill is; no other pill is', () => {
    open('/issues/ENG-1', 'user', { name: 'The login bug', url: 'https://linear.app/acme/issue/ENG-1' })
    goes(last().id, last().path, '/issues/ENG-1?comment=3')
    expect(shownAppPage(s, appPagePill(last().id))).toEqual({ installationId: 'linear', path: '/issues/ENG-1?comment=3', url: 'https://linear.app/acme/issue/ENG-1' })
    setPageTitle(viewSlot({ id: 'mine' }, s), 'My issues')
    expect(shownAppPage(s, 'app:mine')).toEqual({ installationId: 'linear', path: '/issues', title: 'My issues' })
    expect(shownAppPage(s, 'tab:files')).toBeNull()
  })
})

describe('closing an app page', () => {
  it('drops its history and title with it', () => {
    open('/issues/ENG-1')
    const { id } = last()
    goes(id, '/issues/ENG-1', '/issues/ENG-2')
    setPageTitle(id, 'ENG-2')
    dropAppPage(s, id)
    expect(appPages(s)).toEqual([])
    expect([viewPath(id, '/start'), pageTitle(id)]).toEqual(['/start', undefined])
  })

  it('uninstalling its app closes it, in every session; a deleted session keeps nothing', () => {
    open('/issues/ENG-1')
    open('/items/7', 'user', { installationId: 'boards' })
    install(BOARDS)
    expect(paths()).toEqual(['/items/7'])
    expect(readPills(s).order).toEqual([appPagePill(last().id)])
    const { id } = last()
    setPageTitle(id, 'Seven')
    main.emit('sessions.deleted', { sessionId: s })
    expect(appPages(s)).toEqual([])
    expect(pageTitle(id)).toBeUndefined()
  })

  it('added as a view of this session, the view’s pill takes its place; added elsewhere, the tab stays', () => {
    open('/issues/ENG-1')
    open('/issues/ENG-2')
    const [page, other] = appPages(s)
    const saved = (place: Partial<AppView>): AppView => ({ id: 'kept', name: 'Kept', place: 'sessions', path: '/issues/ENG-1', ...place })
    for (const elsewhere of [saved({ place: 'sidebar' }), saved({ project: '/other' }), saved({ path: '/issues' })]) appPageAdded(s, '/shop', page, elsewhere)
    expect(readPills(s).order).toEqual([appPagePill(page.id), appPagePill(other.id)])
    appPageAdded(s, '/shop', page, saved({ project: '/shop' }))
    expect(readPills(s)).toMatchObject({ order: ['app:kept', appPagePill(other.id)], shown: 'app:kept' })
    expect(appPages(s)).toEqual([other])
  })
})

describe('an item of an app not installed', () => {
  const TESTING = installation('testing', 'vqa/testing')
  const absent = { app: 'vqa/testing', appName: 'Testing', kept: 'Batch 4' }
  const openAbsent = (path = '/batches/4') => openAbsentAppPage(s, { installationId: 'testing', path, name: 'Batch 4', absent })

  it('opens a tab saying so, once per item, shown', () => {
    openAbsent()
    openAbsent()
    expect(appPages(s)).toMatchObject([{ installationId: 'testing', path: '/batches/4', absent }])
    expect(readPills(s)).toMatchObject({ order: [appPagePill(last().id)], shown: appPagePill(last().id) })
    openAbsent('/batches/5')
    expect(paths()).toEqual(['/batches/4', '/batches/5'])
  })

  it('stays when the settings change, and is the page once its app is installed again', () => {
    openAbsent()
    install(LINEAR)
    expect(appPages(s)).toHaveLength(1)
    expect(pageInstallation(last())).toBeUndefined()
    // A single app comes back under the same id; another app's new installation is found by its app.
    install(LINEAR, TESTING)
    expect(pageInstallation(last())).toBe(TESTING)
    const again = { ...TESTING, id: 'testing-2' }
    install(again)
    expect(pageInstallation(last())).toBe(again)
    // With two, which one held it cannot be told.
    install(again, { ...TESTING, id: 'testing-3' })
    expect(pageInstallation(last())).toBeUndefined()
    expect(appPages(s)).toHaveLength(1)
  })

  it('a page opened while its app was installed still closes with it', async () => {
    install(LINEAR, BOARDS, TESTING)
    openAppPages(s, [{ installationId: 'testing', path: '/batches/4' }], 'user')
    openAbsent('/batches/5')
    await vi.waitFor(() => expect(appPages(s)).toHaveLength(2))
    install(LINEAR, BOARDS)
    expect(appPages(s).map((p) => p.path)).toEqual(['/batches/5'])
  })
})

describe('what an included app took over left in a session (a test batch of before Testing)', () => {
  const kept = { app: 'vqa/testing', appName: 'Testing', path: '/batches/4', kept: 'Batch 4' }

  it('opens in the app where it is installed: its view in this session moves to it', () => {
    const testing = installation('testing-1', 'vqa/testing', [view('t', '/')])
    install(LINEAR, testing)
    dispatchPills(s, { type: 'open', key: 'app:t' })
    openTakenOverPage(s, kept)
    expect(readPills(s).shown).toBe('app:t')
    expect(viewPath(viewSlot(testing.views[0], s), '/')).toBe('/batches/4')
    expect(appPages(s)).toEqual([])
  })

  it('opens a tab saying the app is not installed, which becomes the page once it is', () => {
    openTakenOverPage(s, kept)
    expect(appPages(s)).toMatchObject([{ installationId: 'vqa/testing', path: '/batches/4', absent: { app: 'vqa/testing', appName: 'Testing', kept: 'Batch 4' } }])
    const testing = installation('testing-1', 'vqa/testing')
    install(LINEAR, testing)
    expect(pageInstallation(last())).toBe(testing)
  })
})
