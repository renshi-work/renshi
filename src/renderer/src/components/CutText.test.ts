import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TooltipProvider } from '@renshi/design/components/tooltip'
import { describe, expect, it } from 'vitest'
import { CutText, type CutTextLines } from './CutText'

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
