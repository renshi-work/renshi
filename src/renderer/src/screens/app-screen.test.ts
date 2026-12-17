import '@/test-window-api'
import { describe, expect, it } from 'vitest'
import { nextScreen, type Screen } from './use-app-screen'

const settings = (backTo?: 'notifications' | 'routines'): Screen => ({ kind: 'settings', page: 'general', backTo })

describe('nextScreen: leaving for another screen', () => {
  it.each(['notifications', 'routines'] as const)('Settings opened from %s goes back there', (kind) => {
    expect(nextScreen({ kind }, settings())).toEqual(settings(kind))
  })

  it('moving between Settings pages keeps where it was opened from', () => {
    expect(nextScreen(settings('routines'), { kind: 'settings', page: 'agents' })).toEqual({ kind: 'settings', page: 'agents', backTo: 'routines' })
    expect(nextScreen(settings(), { kind: 'settings', page: 'agents' })).toEqual({ kind: 'settings', page: 'agents' })
  })

  it('Settings opened from elsewhere does not', () => {
    expect(nextScreen({ kind: 'session' }, settings())).toEqual(settings())
  })

  it('other screens are taken as they are', () => {
    const home: Screen = { kind: 'new', state: 'idle' }
    expect(nextScreen(settings('notifications'), home)).toBe(home)
  })
})
