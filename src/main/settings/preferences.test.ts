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
    ['a setting that is not a simple one', 'projects', {}, /is not a simple setting/],
    ['an unknown highlight mode', 'itemHighlight', 'blink', /Highlight interactive items/],
    ['an unknown highlight color', 'itemHighlightColor', 'teal', /Highlight color/],
    ['an unknown highlight style', 'itemHighlightStyle', 'glow', /Highlight style/],
    ['a short hex', 'itemHighlightCustomColor', '#abc', /Highlight custom color/],
    ['a colour name', 'itemHighlightCustomColor', 'teal', /Highlight custom color/]
  ])('refuses %s', (_case, key, value, message) => {
    expect(() => preferencePatch(key, value)).toThrow(message)
  })

  it('trims an absolute folder, and takes an empty one as the default', () => {
    expect(preferencePatch('reposDir', ' /Users/me/repos ')).toEqual({ reposDir: '/Users/me/repos' })
    expect(preferencePatch('reposDir', '')).toEqual({ reposDir: '' })
  })

  it.each([
    ['itemHighlight', ['off', 'hover', 'always']],
    ['itemHighlightColor', ['orange', 'blue', 'green', 'purple', 'grey', 'custom']],
    ['itemHighlightStyle', ['fill-outline', 'fill', 'outline']]
  ])('takes every %s', (key, values) => {
    for (const value of values) expect(preferencePatch(key, value)).toEqual({ [key]: value })
  })

  it('saves a custom highlight colour as lowercase #rrggbb', () => {
    expect(preferencePatch('itemHighlightCustomColor', 'FDE68A')).toEqual({ itemHighlightCustomColor: '#fde68a' })
    expect(preferencePatch('itemHighlightCustomColor', '#0D9488')).toEqual({ itemHighlightCustomColor: '#0d9488' })
  })
})
