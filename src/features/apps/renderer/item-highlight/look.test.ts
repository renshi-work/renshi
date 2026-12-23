import { describe, expect, it } from 'vitest'
import { parseOklch } from '@/lib/color'
import { itemHighlightLook, pageHighlight, type ItemHighlightSettings } from './look'

const base: ItemHighlightSettings = { itemHighlight: 'hover', itemHighlightColor: 'orange', itemHighlightStyle: 'fill-outline', itemHighlightCustomColor: null }
const look = (patch: Partial<ItemHighlightSettings>, dark = false) => itemHighlightLook({ ...base, ...patch }, dark)

describe('itemHighlightLook', () => {
  it('draws nothing when Off', () => {
    expect(look({ itemHighlight: 'off' })).toBeUndefined()
  })

  it('gives the mode and style as set', () => {
    expect(look({ itemHighlight: 'always', itemHighlightStyle: 'outline' })).toMatchObject({ mode: 'always', style: 'outline' })
  })

  it.each([
    ['orange', 'var(--agent)', 'var(--agent-text)'],
    ['blue', 'var(--info)', 'var(--info)'],
    ['green', 'var(--success)', 'var(--success-text)'],
    ['purple', 'var(--merged)', 'var(--merged)'],
    ['grey', 'var(--primary)', 'var(--primary)']
  ])('draws %s with its tokens', (color, fill, line) => {
    expect(look({ itemHighlightColor: color })).toEqual({ mode: 'hover', style: 'fill-outline', fill, line })
  })

  it('fits a custom colour to the theme: pale yellow darker on light, a deep one lighter on dark', () => {
    const light = parseOklch(look({ itemHighlightColor: 'custom', itemHighlightCustomColor: '#fde68a' })!.fill)!
    expect(light.l).toBe(0.58)
    expect(light.h).toBeGreaterThan(80)
    expect(light.h).toBeLessThan(100)
    const dark = parseOklch(look({ itemHighlightColor: 'custom', itemHighlightCustomColor: '#1e3a8a' }, true)!.line)!
    expect(dark.l).toBe(0.68)
    const kept = parseOklch(look({ itemHighlightColor: 'custom', itemHighlightCustomColor: '#0d9488' })!.fill)!
    expect(kept.l).toBeGreaterThanOrEqual(0.42)
    expect(kept.l).toBeLessThanOrEqual(0.58)
  })

  it('uses the same colour for the fill and the outline of a custom one', () => {
    const l = look({ itemHighlightColor: 'custom', itemHighlightCustomColor: '#0d9488' })!
    expect(l.fill).toBe(l.line)
  })

  it.each([
    ['custom with no colour yet', { itemHighlightColor: 'custom' }],
    ['custom with a malformed colour', { itemHighlightColor: 'custom', itemHighlightCustomColor: 'teal' }],
    ['an unknown colour', { itemHighlightColor: 'teal' }]
  ])('draws orange for %s', (_case, patch) => {
    expect(look(patch)).toMatchObject({ fill: 'var(--agent)', line: 'var(--agent-text)' })
  })

  it('reads an unknown mode as On hover and an unknown style as Fill and outline', () => {
    expect(look({ itemHighlight: 'blink', itemHighlightStyle: 'glow' })).toMatchObject({ mode: 'hover', style: 'fill-outline' })
  })
})

describe('pageHighlight', () => {
  it('draws nothing in check_app’s picture, even in Always', () => {
    const always = { ...base, itemHighlight: 'always' }
    expect(pageHighlight(always, { plain: true }, false)).toBeUndefined()
    expect(pageHighlight(always, { plain: true, theme: 'dark', width: 400 }, true)).toBeUndefined()
    expect(pageHighlight(always, undefined, false)).toMatchObject({ mode: 'always' })
  })
})
