import { describe, expect, it, vi } from 'vitest'
import { NO_FILTER, type AppNotification, type NotificationApp, type NotificationKind } from '../shared'

// The list's helpers are pure; the module also holds the actions, which reach main and the toasts: never called here.
const state = vi.hoisted(() => ({ apps: [] as NotificationApp[], items: [] as AppNotification[] }))
vi.mock('./client', () => ({ notificationsClient: {}, appsClient: {} }))
vi.mock('./use-notifications', () => ({
  notifications: () => ({ items: state.items, apps: state.apps, trouble: [] }),
  previewNotifications: () => ({ items: [], apps: [], trouble: [] })
}))
vi.mock('./apps', () => ({ notificationsApps: () => ({}) }))
vi.mock('sonner', () => ({ toast: () => {} }))

const {
  actionsOf,
  archivableRead,
  kindChoices,
  notificationAge,
  openNotifications,
  predefinedViews,
  sameFilter,
  serviceNames,
  shownNotifications,
  suggestedViewName,
  tabCount,
  unreadLabel,
  notificationsPlace,
  ALL_VIEW,
  INBOX_VIEW
} = await import('./list')

const kind = (id: string, label: string): NotificationKind => ({ id, label, quick: [], list: true, banner: false, sound: false })
const linear: NotificationApp = { app: 'vqa/linear', name: 'Linear', kinds: [kind('mention', 'Mentions'), kind('comment', 'Comments')], actions: [], deletes: true }
const jira: NotificationApp = { app: 'vqa/jira', name: 'Jira', kinds: [kind('comment', 'Comments')], actions: [], deletes: false }
const apps = [linear, jira]

const note = (id: string, extra: Partial<AppNotification> = {}): AppNotification => ({
  id,
  installation: 'i1',
  app: 'vqa/linear',
  kind: 'comment',
  title: `Issue ${id}`,
  text: 'Maya commented',
  at: 0,
  read: false,
  ...extra
})
const place = { selected: null, together: [], lead: null, view: INBOX_VIEW, filter: NO_FILTER, searching: false }

describe('filters', () => {
  it("two apps' kinds of one name are one choice", () => {
    expect(kindChoices(apps)).toEqual([
      { label: 'Mentions', keys: ['vqa/linear#mention'] },
      { label: 'Comments', keys: ['vqa/linear#comment', 'vqa/jira#comment'] }
    ])
  })

  it('offers Inbox, All, Unread, Mentions only when an app has them, and Archived', () => {
    expect(predefinedViews(apps).map((v) => [v.id, v.name])).toEqual([
      ['inbox', 'Inbox'],
      ['all', 'All'],
      ['unread', 'Unread'],
      ['mentions', 'Mentions'],
      ['archived', 'Archived']
    ])
    expect(predefinedViews([jira]).map((v) => v.name)).toEqual(['Inbox', 'All', 'Unread', 'Archived'])
  })

  it('reads a view saved before the archive as Inbox, not as All', () => {
    const [inbox, all] = predefinedViews(apps)
    const old = { query: '', unread: false, apps: [], kinds: [] }
    expect(sameFilter(old, inbox!.filter)).toBe(true)
    expect(sameFilter(old, all!.filter)).toBe(false)
  })

  it('compares filters whatever the order of their lists and the spaces around the search', () => {
    expect(sameFilter({ ...NO_FILTER, apps: ['b', 'a'], query: ' bug ' }, { ...NO_FILTER, apps: ['a', 'b'], query: 'bug' })).toBe(true)
    expect(sameFilter({ ...NO_FILTER, unread: true }, NO_FILTER)).toBe(false)
  })

  it('names a new view after its first two parts', () => {
    expect(suggestedViewName(apps, { ...NO_FILTER, kinds: ['vqa/jira#comment'], apps: ['vqa/linear'], unread: true })).toBe('Comments · Linear')
    expect(suggestedViewName(apps, NO_FILTER)).toBe('View')
    expect(suggestedViewName(apps, { ...NO_FILTER, archived: 'only' })).toBe('Archived')
    expect(suggestedViewName(apps, { ...NO_FILTER, kinds: ['vqa/jira#comment'], apps: ['vqa/linear'], archived: 'only' })).toBe('Comments · Archived')
  })
})

describe('what the list shows', () => {
  const items = [note('a', { read: true }), note('b'), note('c', { read: true }), note('d', { app: 'vqa/jira', title: 'Login fails' })]

  it('narrows to the filter: unread, an app, words of the title or the app name', () => {
    const shown = (filter: Partial<typeof NO_FILTER>) => shownNotifications(items, apps, { ...place, filter: { ...NO_FILTER, ...filter } }).map((n) => n.id)
    expect(shown({})).toEqual(['a', 'b', 'c', 'd'])
    expect(shown({ unread: true })).toEqual(['b', 'd'])
    expect(shown({ apps: ['vqa/jira'] })).toEqual(['d'])
    expect(shown({ query: 'jira login' })).toEqual(['d'])
  })

  it('Inbox hides archived ones, All shows them, Archived shows only them; search narrows the open tab', () => {
    const list = [note('a'), note('b', { read: true, archived: true, title: 'Login fails' }), note('c', { read: true })]
    const [inbox, all, , , archived] = predefinedViews(apps)
    const shown = (filter: typeof NO_FILTER, query = '') => shownNotifications(list, apps, { ...place, filter: { ...filter, query } }).map((n) => n.id)
    expect(shown(inbox!.filter)).toEqual(['a', 'c'])
    expect(shown(all!.filter)).toEqual(['a', 'b', 'c'])
    expect(shown(archived!.filter)).toEqual(['b'])
    expect(shown(inbox!.filter, 'login')).toEqual([])
    expect(shown(all!.filter, 'login')).toEqual(['b'])
  })

  it('counts unread ones on Inbox, Mentions and saved views, none on All, Unread and Archived', () => {
    const list = [note('a'), note('b', { kind: 'mention' }), note('c', { read: true, archived: true })]
    const counts = Object.fromEntries(predefinedViews(apps).map((v) => [v.id, tabCount(v, list, apps)]))
    expect(counts).toEqual({ inbox: 2, all: 0, unread: 0, mentions: 1, archived: 0 })
    expect(tabCount({ id: 'v1', name: 'Linear', filter: { ...NO_FILTER, apps: ['vqa/linear'] } }, list, apps)).toBe(2)
  })

  it('Archive all read takes the read ones not archived yet; no app action on an archived one', () => {
    const list = [note('a'), note('b', { read: true }), note('c', { read: true, archived: true })]
    expect(archivableRead(list).map((n) => n.id)).toEqual(['b'])
    const snoozing = { ...linear, actions: [{ id: 'snooze', label: 'Snooze', key: 'H' }] }
    expect(actionsOf(snoozing, [note('a')]).map((a) => a.id)).toEqual(['snooze'])
    expect(actionsOf(snoozing, [note('a'), note('c', { archived: true })])).toEqual([])
  })

  it('opens on Inbox, and on All for an archived one', () => {
    state.items = [note('a'), note('b', { read: true, archived: true })]
    openNotifications('a')
    expect(notificationsPlace()).toMatchObject({ view: 'inbox', selected: 'a' })
    openNotifications('b')
    expect(notificationsPlace()).toMatchObject({ view: ALL_VIEW, selected: 'b', filter: { archived: 'any' } })
    openNotifications()
    expect(notificationsPlace()).toMatchObject({ view: 'inbox', selected: null })
  })

  it('with unread ones only, keeps the open one and those selected with it after they are read', () => {
    const shown = shownNotifications(items, apps, { ...place, filter: { ...NO_FILTER, unread: true }, selected: 'a', together: ['a', 'c'] })
    expect(shown.map((n) => n.id)).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('notificationAge', () => {
  const now = new Date(2026, 11, 7, 15, 0).getTime()
  const ago = (ms: number) => notificationAge(now - ms, now)

  it('counts minutes, then hours the same day', () => {
    expect(ago(59_000)).toBe('now')
    expect(ago(60_000)).toBe('1m')
    expect(ago(59 * 60_000)).toBe('59m')
    expect(ago(60 * 60_000)).toBe('1h')
    expect(ago(15 * 3600_000 - 60_000)).toBe('14h')
  })

  it('then says Yesterday, then the date', () => {
    expect(ago(15 * 3600_000 + 60_000)).toBe('Yesterday')
    const older = new Date(2026, 11, 5, 12, 0).getTime()
    expect(notificationAge(older, now)).toBe(new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(older))
  })
})

describe('serviceNames', () => {
  it('names each app once: "Linear", "Linear and Jira"', () => {
    state.apps = apps
    expect(serviceNames([note('a'), note('b')])).toBe('Linear')
    expect(serviceNames([note('a'), note('b', { app: 'vqa/jira' }), note('c')])).toBe('Linear and Jira')
    expect(serviceNames([])).toBe('')
  })
})

describe('unreadLabel', () => {
  it('gives the count up to 99, then 99+', () => {
    expect(unreadLabel(1)).toBe('1')
    expect(unreadLabel(99)).toBe('99')
    expect(unreadLabel(100)).toBe('99+')
  })
})
