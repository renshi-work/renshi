import { describe, expect, it } from 'vitest'
import type { NotificationsSettingsPart, NotificationView } from '../shared'
import { NO_FILTER } from '../shared'
import { notificationAlerts, removeNotificationView, saveNotificationView } from './settings'

const settings = (over: Partial<NotificationsSettingsPart['notifications']> = {}): NotificationsSettingsPart => ({
  notifications: { apps: {}, views: [], ...over },
  notificationSound: 'Glass'
})
const view = (over: Partial<NotificationView> = {}): NotificationView => ({ id: 'v1', name: 'Mentions', filter: NO_FILTER, ...over })

describe('notification settings actions', () => {
  it("sets an app's general switches, keeping the others and its kinds'", () => {
    const s = settings({ apps: { 'acme/app': { list: true, kinds: { mention: { sound: true } } } } })
    expect(notificationAlerts(s, 'acme/app', undefined, { banner: true }).notifications?.apps['acme/app']).toEqual({
      list: true,
      banner: true,
      kinds: { mention: { sound: true } }
    })
  })

  it("sets one kind's switches, keeping its others", () => {
    const s = settings({ apps: { 'acme/app': { kinds: { mention: { sound: true } } } } })
    expect(notificationAlerts(s, 'acme/app', 'mention', { banner: false }).notifications?.apps['acme/app']).toEqual({ kinds: { mention: { sound: true, banner: false } } })
    expect(notificationAlerts(settings(), 'new/app', 'comment', { list: false }).notifications?.apps['new/app']).toEqual({ kinds: { comment: { list: false } } })
  })

  it('saves a view trimmed, replaces one of the same id, and refuses one without a name', () => {
    const added = saveNotificationView(settings(), view({ name: '  Mentions ' })).notifications!
    expect(added.views).toEqual([view()])
    const s = settings({ views: [view(), view({ id: 'v2', name: 'Linear' })] })
    expect(saveNotificationView(s, view({ name: 'Mine' })).notifications!.views.map((v) => v.name)).toEqual(['Mine', 'Linear'])
    expect(() => saveNotificationView(s, view({ name: '  ' }))).toThrow('Give the view a name.')
  })

  it('removes a view, keeping the apps’ switches', () => {
    const s = settings({ apps: { 'acme/app': { banner: true } }, views: [view(), view({ id: 'v2' })] })
    expect(removeNotificationView(s, 'v1').notifications).toEqual({ apps: { 'acme/app': { banner: true } }, views: [view({ id: 'v2' })] })
  })
})
