import { describe, expect, it } from 'vitest'
import { frameHeight } from './frame-height'
import { pageContext, type Look } from './page-context'

const look = (over: Partial<Look> = {}): Look => ({ dark: true, token: (name) => (name === '--radius' ? '0.625rem' : `value(${name})`), fontSans: 'Inter', fontMono: '', ...over })

describe('pageContext', () => {
  it("says the theme, the place and the window's look, and nothing of the user", () => {
    const context = pageContext(look(), 640, 'fr-BE')
    expect(Object.keys(context).sort()).toEqual(['availableDisplayModes', 'containerDimensions', 'displayMode', 'locale', 'platform', 'styles', 'theme'])
    expect(context).toMatchObject({ theme: 'dark', displayMode: 'inline', availableDisplayModes: ['inline'], containerDimensions: { width: 640, maxHeight: 560 }, locale: 'fr-BE' })
  })

  it("gives the standard's variables from Renshi's tokens, leaving out what has no value", () => {
    const variables = pageContext(look(), 1, 'en').styles!.variables!
    expect(variables['--color-background-primary']).toBe('value(--background)')
    expect(variables['--color-text-secondary']).toBe('value(--muted-foreground)')
    expect(variables['--border-radius-md']).toBe('calc(0.625rem * 0.8)')
    expect(variables['--font-sans']).toBe('Inter')
    expect(variables).not.toHaveProperty('--font-mono')
    expect(pageContext(look({ token: () => '' }), 1, 'en').styles!.variables).not.toHaveProperty('--color-background-primary')
  })
})

describe('frameHeight', () => {
  it('is what the page asks, up to the limit, and none for an empty page', () => {
    expect([120.2, 560, 1e9, 1].map(frameHeight)).toEqual([121, 560, 560, 1])
    for (const asked of [0, -5, 0.2, NaN]) expect(frameHeight(asked)).toBeUndefined()
  })
})
