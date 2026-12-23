import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ItemHighlightBlock } from './ItemHighlightSetting'
import type { ItemHighlightSettings } from './look'

const base: ItemHighlightSettings = { itemHighlight: 'hover', itemHighlightColor: 'orange', itemHighlightStyle: 'fill-outline', itemHighlightCustomColor: null }
const render = (patch: Partial<ItemHighlightSettings> = {}) =>
  renderToStaticMarkup(createElement(ItemHighlightBlock, { settings: { ...base, ...patch }, dark: false, onChange: () => {} }))

describe('Settings → Appearance, Highlight interactive items', () => {
  it('Off shows the setting alone', () => {
    const html = render({ itemHighlight: 'off' })
    expect(html).toContain('Highlight interactive items')
    expect(html).not.toContain('role="radiogroup"')
    expect(html).not.toContain('>Style<')
    expect(html).not.toContain('data-renshi-highlight')
  })

  it('On hover shows the colour, the style and the miniature, drawn as the pages are', () => {
    const html = render()
    expect(html).toContain('role="radiogroup"')
    expect(html).toContain('>Style<')
    expect(html).toContain('data-renshi-highlight="hover"')
    expect(html).toContain('data-renshi-highlight-style="fill-outline"')
    expect(html).toContain('--renshi-mark:var(--agent)')
    expect(html).toContain('aria-hidden="true"')
    expect(html.match(/data-renshi-item=""/g)).toHaveLength(4)
    expect(html.match(/data-renshi-item-hover=""/g)).toHaveLength(1)
  })

  it('Always marks every item of the miniature', () => {
    expect(render({ itemHighlight: 'always', itemHighlightStyle: 'outline' })).toContain('data-renshi-highlight="always" data-renshi-highlight-style="outline"')
  })
})
