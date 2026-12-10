import '@/test-window-api'
import { describe, expect, it } from 'vitest'
import { nextScreen, type Screen } from './use-app-screen'

const settings = (fromNotifications?: boolean): Screen => ({ kind: 'settings', page: 'general', fromNotifications })

describe('nextScreen: leaving for another screen', () => {
  it('Settings opened from Notifications goes back there', () => {
    expect(nextScreen({ kind: 'notifications' }, settings())).toEqual(settings(true))
  })

  it('moving between Settings pages keeps where it was opened from', () => {
    expect(nextScreen(settings(true), { kind: 'settings', page: 'agents' })).toEqual({ kind: 'settings', page: 'agents', fromNotifications: true })
    expect(nextScreen(settings(false), { kind: 'settings', page: 'agents' })).toEqual({ kind: 'settings', page: 'agents', fromNotifications: false })
  })

  it('Settings opened from elsewhere does not', () => {
    expect(nextScreen({ kind: 'session' }, settings())).toEqual(settings(false))
  })

  it('other screens are taken as they are', () => {
    const home: Screen = { kind: 'new', state: 'idle' }
    expect(nextScreen(settings(true), home)).toBe(home)
  })
})
