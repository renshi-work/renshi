import { describe, expect, it } from 'vitest'
import { preferencePatch } from './preferences'

describe('preferencePatch', () => {
  it('sets a simple value', () => {
    expect(preferencePatch('theme', 'light')).toEqual({ theme: 'light' })
  })

  it.each([
    ['an unknown key', 'colour', 'red', /"colour" is not a simple setting/],
    ['a value outside the allowed ones', 'theme', 'sepia', /Theme: .*Allowed: "dark" \| "light" \| "system"/],
    ['a value of the wrong type', 'keepAwake', 'yes', /Keep the computer awake/],
    ['a relative folder', 'reposDir', 'code/repos', /Give an absolute folder path/],
    ['a setting that is not a simple one', 'projects', {}, /is not a simple setting/]
  ])('refuses %s', (_case, key, value, message) => {
    expect(() => preferencePatch(key, value)).toThrow(message)
  })

  it('trims an absolute folder, and takes an empty one as the default', () => {
    expect(preferencePatch('reposDir', ' /Users/me/repos ')).toEqual({ reposDir: '/Users/me/repos' })
    expect(preferencePatch('reposDir', '')).toEqual({ reposDir: '' })
  })
})
