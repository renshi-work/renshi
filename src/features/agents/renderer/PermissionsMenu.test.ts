import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TooltipProvider } from '@renshi/design/components/tooltip'
import { PermissionsMenu } from './PermissionsMenu'

describe('PermissionsMenu', () => {
  it('is a menu button named after the mode, without a native tooltip', () => {
    const html = renderToStaticMarkup(
      createElement(TooltipProvider, null, createElement(PermissionsMenu, { value: 'ask', provider: 'claude', onChange: () => {} }))
    )
    expect(html).toContain('aria-haspopup="menu"')
    expect(html).toContain('aria-label="Permissions: Ask first"')
    expect(html).not.toContain('title=')
  })
})
