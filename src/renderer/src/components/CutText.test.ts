import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TooltipProvider } from '@renshi/design/components/tooltip'
import { describe, expect, it } from 'vitest'
import { CutText, isCut, type CutTextLines } from './CutText'

const render = (lines?: CutTextLines) =>
  renderToStaticMarkup(createElement(TooltipProvider, null, createElement(CutText, { text: 'Balances speed and reasoning depth', lines, className: 'text-xs' })))

describe('CutText', () => {
  it('stays on one line by default', () => {
    const html = render()
    expect(html).toContain('truncate')
    expect(html).not.toContain('line-clamp')
  })

  it('wraps onto the lines asked, then cuts', () => {
    const html = render(3)
    expect(html).toContain('line-clamp-3')
    expect(html).toContain('wrap-break-word')
    expect(html).not.toContain('truncate')
    expect(html).toContain('text-xs')
    expect(html).toContain('Balances speed and reasoning depth')
  })
})

describe('isCut', () => {
  const box = (scrollWidth: number, clientWidth: number, scrollHeight: number, clientHeight: number) =>
    ({ scrollWidth, clientWidth, scrollHeight, clientHeight }) as HTMLElement

  it('on one line, by its width', () => {
    expect(isCut(box(300, 200, 16, 16), 1)).toBe(true)
    expect(isCut(box(200, 200, 16, 16), 1)).toBe(false)
  })

  it('on more lines, by its height', () => {
    expect(isCut(box(200, 200, 64, 48), 3)).toBe(true)
    expect(isCut(box(200, 200, 32, 32), 2)).toBe(false)
  })

  it('on more lines, a wide scroll width with no extra height is not cut', () => {
    expect(isCut(box(400, 200, 48, 48), 3)).toBe(false)
  })
})
