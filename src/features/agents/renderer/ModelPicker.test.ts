import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_AGENTS, DEFAULT_CONNECTIONS } from '../shared'
import { TEST_CATALOGS } from '../shared/testing/catalogs'

vi.mock('./use-catalogs', () => ({ useCatalogs: () => TEST_CATALOGS, refreshCatalog: () => {} }))
vi.mock('./use-codex-workspaces', () => ({ useCodexWorkspaces: () => ({ workspaces: [] }), chosenWorkspace: () => undefined, refreshWorkspaces: () => {} }))
vi.mock('./use-providers', () => ({ useProviders: () => [] }))
vi.mock('@/hooks/use-settings', () => ({ useSettings: () => ({ agents: DEFAULT_AGENTS, connections: DEFAULT_CONNECTIONS, loadout: [] }) }))

const { ModelPicker } = await import('./ModelPicker')

const MODEL = 'a-model-id-far-too-long-for-a-narrow-composer'
const render = (narrow?: boolean) =>
  renderToStaticMarkup(
    createElement(ModelPicker, { value: { provider: 'claude', model: MODEL, effort: 'medium', fast: false }, permission: 'ask', onChange: () => {}, narrow })
  )

describe('ModelPicker', () => {
  it('has the whole name in its button, cut on screen only in the composer', () => {
    expect(render(true)).toMatch(new RegExp(`<span class="[^"]*truncate[^"]*">${MODEL}</span>`))
    expect(render()).toContain(MODEL)
    expect(render()).not.toContain('truncate')
  })
})
