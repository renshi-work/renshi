import { describe, expect, it, vi } from 'vitest'
import type { AppInstallation, AppView } from '../../shared'
import type { ViewSession } from './app-views'

vi.mock('@/hooks/use-settings', () => ({ onSettingsChange: () => () => {}, readSettings: () => ({ apps: [] }), saveSettings: () => {} }))
vi.mock('../pages/app-pages', () => ({ viewPill: (id: string) => `app:${id}` }))
const { removedViews, shownAgain } = await import('./removed-views')

const view = (more: Partial<AppView> = {}): AppView => ({ id: 'v', name: 'Desk', place: 'sessions', path: '/', ...more })
const installation = (views: AppView[]): AppInstallation => ({ id: 'i', app: 'acme/desk', name: 'Desk', createdAt: 0, views })
const session: ViewSession = { project: '/shop', known: { path: '/shop', name: 'shop', addedAt: 0, git: true }, manifest: () => undefined }
const ids = (views: AppView[], open: string[], deleted = new Map<string, { installationId: string; view: AppView }>()) =>
  removedViews({ apps: [installation(views)], viewOrder: [] }, session, open, deleted).map((v) => v.view.id)

describe('a view taken out of a project while a session has its tab', () => {
  it('is said only where its tab is open', () => {
    const elsewhere = [view({ projects: ['/blog'] })]
    expect(ids(elsewhere, ['app:v'])).toEqual(['v'])
    expect(ids(elsewhere, ['tab:files'])).toEqual([])
    expect(ids([view()], ['app:v'])).toEqual([])
  })

  it('holds for a view deleted since, not for one of an app uninstalled', () => {
    expect(ids([], ['app:v'], new Map([['v', { installationId: 'i', view: view() }]]))).toEqual(['v'])
    expect(ids([], ['app:v'], new Map([['v', { installationId: 'gone', view: view() }]]))).toEqual([])
  })

  it('shows again in this project: with the others it is still in, or alone once deleted', () => {
    expect(shownAgain(installation([view({ projects: ['/blog'] })]), view(), '/shop').projects).toEqual(['/blog', '/shop'])
    expect(shownAgain(installation([]), view({ projects: ['/blog'] }), '/shop').projects).toEqual(['/shop'])
  })
})
