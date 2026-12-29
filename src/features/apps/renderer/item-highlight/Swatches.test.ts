import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Swatches } from './Swatches'

const render = (value: 'orange' | 'blue' | 'custom', customHex: string | null = null) =>
  renderToStaticMarkup(createElement(Swatches, { value, customHex, onChange: () => {} }))

const radios = (html: string) => [...html.matchAll(/<button[^>]*role="radio"[^>]*>/g)].map((m) => m[0])
const attr = (tag: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(tag)?.[1]

describe('Swatches', () => {
  it('are six named radios in one group, the chosen one checked', () => {
    const html = render('blue')
    expect(html).toContain('role="radiogroup"')
    const items = radios(html)
    expect(items.map((t) => attr(t, 'aria-label'))).toEqual(['Orange', 'Blue', 'Green', 'Purple', 'Grey', 'Custom'])
    expect(items.map((t) => attr(t, 'title'))).toEqual(['Orange', 'Blue', 'Green', 'Purple', 'Grey', 'Custom'])
    expect(items.map((t) => attr(t, 'aria-checked'))).toEqual(['false', 'true', 'false', 'false', 'false', 'false'])
  })

  it('draw each preset from its token, never a literal colour', () => {
    const items = radios(render('orange'))
    expect(attr(items[0], 'style')).toBe('--swatch:var(--agent)')
    expect(attr(items[4], 'style')).toBe('--swatch:var(--primary)')
  })

  it('show a pipette on Custom until a colour is picked, then the colour as picked', () => {
    expect(render('custom')).toContain('lucide-pipette')
    const picked = render('custom', '#fde68a')
    expect(picked).not.toContain('lucide-pipette')
    expect(attr(radios(picked)[5], 'style')).toBe('--swatch:#fde68a')
  })
})
