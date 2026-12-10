import { describe, expect, it } from 'vitest'
import { initials, pathColor, projectAvatar, PROJECT_COLORS } from './project-avatar'

describe('projectAvatar', () => {
  it('takes the initials of the first two words', () => {
    expect(initials('web-shop')).toBe('WS')
    expect(initials('mobile-api')).toBe('MA')
    expect(initials('renshi-desktop')).toBe('RD')
    expect(initials('my_project.v2')).toBe('MP')
    expect(initials('Big Data Lake')).toBe('BD')
    expect(initials('ourConductor')).toBe('OC')
    expect(initials('HTTPServer')).toBe('HS')
  })

  it('gives a one-word name its first two letters', () => {
    expect(initials('odoo')).toBe('OD')
    expect(initials('X')).toBe('X')
    expect(initials('.config')).toBe('CO')
    expect(initials('école')).toBe('ÉC')
  })

  it('falls back to the folder name, then to a question mark', () => {
    expect(projectAvatar('', '/work/web-shop').letters).toBe('WS')
    expect(projectAvatar('', 'C:\\work\\mobile-api').letters).toBe('MA')
    expect(projectAvatar('--', '/').letters).toBe('?')
  })

  it('picks the colour from the path, the same every time', () => {
    const color = pathColor('/work/web-shop')
    expect(color).toBeGreaterThanOrEqual(1)
    expect(color).toBeLessThanOrEqual(PROJECT_COLORS)
    expect(pathColor('/work/web-shop')).toBe(color)
    expect(projectAvatar('web-shop', '/work/web-shop').color).toBe(color)
    // Two projects of the same name in different folders may differ: the name plays no part.
    expect(projectAvatar('anything', '/work/web-shop').color).toBe(color)
  })

  it('spreads paths over the eight colours', () => {
    const seen = new Set(Array.from({ length: 64 }, (_, i) => pathColor(`/work/project-${i}`)))
    expect(seen.size).toBe(PROJECT_COLORS)
  })

  it("lets the project's settings win", () => {
    expect(projectAvatar('web-shop', '/p', { letters: 'Q' })).toEqual({ letters: 'Q', color: pathColor('/p') })
    expect(projectAvatar('web-shop', '/p', { letters: ' xyz ', color: 5 })).toEqual({ letters: 'xy', color: 5 })
    expect(projectAvatar('web-shop', '/p', { letters: '  ' }).letters).toBe('WS')
  })

  it('ignores a colour out of range', () => {
    for (const color of [0, 9, 2.5, -1]) expect(projectAvatar('a', '/p', { color }).color).toBe(pathColor('/p'))
  })
})
