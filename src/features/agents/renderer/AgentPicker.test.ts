import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@renshi/design/components/tooltip'

vi.mock('./use-providers', () => ({ useProviders: () => [] }))

const { AgentPicker } = await import('./AgentPicker')

const render = (fixed: boolean, narrow?: boolean) =>
  renderToStaticMarkup(
    createElement(TooltipProvider, null, createElement(AgentPicker, { value: 'codex', onChange: () => {}, fixed, narrow }))
  )

describe('AgentPicker', () => {
  it('once fixed, is the mark alone, named and reachable for its tooltip', () => {
    const html = render(true)
    expect(html).toMatch(/^<span [^>]*role="img"/)
    expect(html).toContain('aria-label="Agent: Codex"')
    expect(html).toContain('tabindex="0"')
    expect(html).toContain('data-slot="tooltip-trigger"')
    expect(html).toContain('<svg')
    expect(html).not.toContain('aria-haspopup')
  })

  it('before the conversation starts, is a menu button', () => {
    const html = render(false)
    expect(html).toContain('aria-haspopup="menu"')
    expect(html).toContain('aria-label="Agent: Codex"')
    expect(html).not.toContain('data-slot="tooltip-trigger"')
  })

  it('drops its chevron and padding with the container only where it is told it is in one', () => {
    for (const fixed of [true, false]) {
      expect(render(fixed, true)).toContain('@lg:')
      expect(render(fixed)).not.toContain('@lg:')
    }
    expect(render(false, true)).toContain('data-slot="tooltip-trigger"')
    expect(render(false, true)).toMatch(/<svg[^>]*class="[^"]*hidden @lg:block[^"]*"[^>]*data-icon="inline-end"/)
  })
})
