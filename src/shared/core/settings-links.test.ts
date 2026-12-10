import { describe, expect, it } from 'vitest'
import { isSettingsLink, parseSettingsLink, settingsLink } from './settings-links'

describe('settings links', () => {
  it('reads back what it writes', () => {
    const href = settingsLink({ kind: 'skill', id: 'abc' })
    expect(href).toBe('renshi://settings/app/skills?skill=abc')
    expect(parseSettingsLink(href)).toEqual({ kind: 'skill', id: 'abc' })
  })

  it('still reads the vqa:// links saved before the rename', () => {
    expect(isSettingsLink('vqa://settings/project?row=project-setup')).toBe(true)
    expect(parseSettingsLink('vqa://settings/project/variables?var=API_KEY&scope=project')).toEqual({ kind: 'variable', key: 'API_KEY', scope: 'project' })
    expect(parseSettingsLink('vqa://preview/a/notifications')).toBeNull()
    expect(isSettingsLink('https://example.com/settings/')).toBe(false)
  })
})
