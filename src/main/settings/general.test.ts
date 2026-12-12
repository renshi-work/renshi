import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../shared/settings'

vi.mock('electron', () => ({ app: { getPath: () => '', getVersion: () => '0', isPackaged: false } }))
const { settingsPatch } = await import('./actions')

const settings = () => structuredClone(DEFAULT_SETTINGS)

describe('general actions', () => {
  it('trims the user’s name, and an empty one forgets it', () => {
    expect(settingsPatch(settings(), { type: 'user.name', name: '  Ada  ' })).toEqual({ userName: 'Ada' })
    expect(settingsPatch({ ...settings(), userName: 'Ada' }, { type: 'user.name', name: '  ' })).toEqual({ userName: undefined })
  })

  it('keeps a trimmed feedback email, forgets an empty one and refuses one that is not an address', () => {
    expect(settingsPatch(settings(), { type: 'feedback.email', email: ' ada@example.com ' })).toEqual({ feedbackEmail: 'ada@example.com' })
    expect(settingsPatch({ ...settings(), feedbackEmail: 'ada@example.com' }, { type: 'feedback.email', email: '' })).toEqual({ feedbackEmail: undefined })
    expect(() => settingsPatch(settings(), { type: 'feedback.email', email: 'ada at home' })).toThrow('email address')
  })

  it('marks the onboarding done', () => {
    expect(settingsPatch(settings(), { type: 'onboarded' })).toEqual({ onboarded: true })
  })

  it('an executable takes an absolute path that need not exist yet, and "" clears it', () => {
    const s = { ...settings(), executables: { git: '/usr/bin/git' } }
    expect(settingsPatch(s, { type: 'executable', tool: 'claude', path: ' /nowhere/claude ' })).toEqual({ executables: { git: '/usr/bin/git', claude: '/nowhere/claude' } })
    expect(settingsPatch(s, { type: 'executable', tool: 'git', path: '' })).toEqual({ executables: {} })
  })

  it('refuses a relative executable path and a tool Renshi does not run', () => {
    expect(() => settingsPatch(settings(), { type: 'executable', tool: 'git', path: 'bin/git' })).toThrow('absolute path')
    expect(() => settingsPatch(settings(), { type: 'executable', tool: 'npm' as never, path: '/usr/bin/npm' })).toThrow('Unknown tool')
  })
})
