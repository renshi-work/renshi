import { describe, expect, it, vi } from 'vitest'
import { NO_FILTER, type AppNotification, type NotificationApp, type NotificationKind } from '../shared'

// The list's helpers are pure; the module also holds the actions, which reach main and the toasts: never called here.
const state = vi.hoisted(() => ({ apps: [] as NotificationApp[] }))
vi.mock('./client', () => ({ notificationsClient: {}, appsClient: {} }))
vi.mock('./use-notifications', () => ({
  notifications: () => ({ items: [], apps: state.apps, trouble: [] }),
  previewNotifications: () => ({ items: [], apps: [], trouble: [] })
}))
vi.mock('./apps', () => ({ notificationsApps: () => ({}) }))
vi.mock('sonner', () => ({ toast: () => {} }))

const { kindChoices, notificationAge, predefinedViews, sameFilter, serviceNames, shownNotifications, suggestedViewName, unreadLabel, ALL_VIEW } = await import('./list')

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
const place = { selected: null, together: [], lead: null, view: ALL_VIEW, filter: NO_FILTER, searching: false }

describe('filters', () => {
  it("two apps' kinds of one name are one choice", () => {
    expect(kindChoices(apps)).toEqual([
      { label: 'Mentions', keys: ['vqa/linear#mention'] },
      { label: 'Comments', keys: ['vqa/linear#comment', 'vqa/jira#comment'] }
    ])
  })

  it('offers Mentions only when an app has them', () => {
    expect(predefinedViews(apps).map((v) => v.name)).toEqual(['All', 'Unread', 'Mentions'])
    expect(predefinedViews([jira]).map((v) => v.name)).toEqual(['All', 'Unread'])
  })

  it('compares filters whatever the order of their lists and the spaces around the search', () => {
    expect(sameFilter({ ...NO_FILTER, apps: ['b', 'a'], query: ' bug ' }, { ...NO_FILTER, apps: ['a', 'b'], query: 'bug' })).toBe(true)
    expect(sameFilter({ ...NO_FILTER, unread: true }, NO_FILTER)).toBe(false)
  })

  it('names a new view after its first two parts', () => {
    expect(suggestedViewName(apps, { ...NO_FILTER, kinds: ['vqa/jira#comment'], apps: ['vqa/linear'], unread: true })).toBe('Comments · Linear')
    expect(suggestedViewName(apps, NO_FILTER)).toBe('View')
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
