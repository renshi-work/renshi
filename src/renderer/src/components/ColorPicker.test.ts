import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ColorPicker } from './ColorPicker'

const render = (value: string) => renderToStaticMarkup(createElement(ColorPicker, { value, onChange: () => {}, onCommit: () => {} }))

describe('ColorPicker', () => {
  it('shows the colour in its Hex field, labelled', () => {
    const html = render('#0d9488')
    expect(html).toMatch(/<label[^>]*for="([^"]+)"[^>]*>Hex<\/label>/)
    const id = /<label[^>]*for="([^"]+)"/.exec(html)![1]
    expect(html).toMatch(new RegExp(`<input[^>]*id="${id}"[^>]*value="#0d9488"`))
  })

  it('has the area and the hue as named sliders, on the colour', () => {
    const html = render('#ff0000')
    expect(html).toContain('aria-label="Saturation and brightness"')
    expect(html).toContain('aria-label="Hue"')
    expect(html).toContain('--picker-hue:#ff0000')
    expect(html).toContain('--picker-x:100%')
    expect(html).toContain('--picker-y:0%')
  })
})
