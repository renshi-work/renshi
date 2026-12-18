import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@renshi/design/components/tooltip'
import { TEST_CATALOGS } from '../shared/testing/catalogs'

vi.mock('./use-catalogs', () => ({ useCatalogs: () => TEST_CATALOGS, refreshCatalog: () => {} }))
vi.mock('./use-providers', () => ({ useProviders: () => [] }))

const { PermissionsMenu } = await import('./PermissionsMenu')

describe('PermissionsMenu', () => {
  it('is a menu button named after the mode, without a native tooltip', () => {
    const html = renderToStaticMarkup(
      createElement(TooltipProvider, null, createElement(PermissionsMenu, { value: 'ask', provider: 'claude', model: 'claude-opus-5-5', onChange: () => {} }))
    )
    expect(html).toContain('aria-haspopup="menu"')
    expect(html).toContain('aria-label="Permissions: Ask first"')
    expect(html).not.toContain('title=')
  })
})
