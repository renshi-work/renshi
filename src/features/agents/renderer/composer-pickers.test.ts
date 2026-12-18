import '@/test-window-api'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@renshi/design/components/tooltip'
import { DEFAULT_AGENTS, DEFAULT_CONNECTIONS } from '../shared'
import { TEST_CATALOGS } from '../shared/testing/catalogs'

// Rendered to a string: the stores have no server snapshot.
vi.mock('./use-providers', () => ({ useProviders: () => [] }))
vi.mock('./use-codex-workspaces', () => ({ useCodexWorkspaces: () => ({ workspaces: [] }), chosenWorkspace: () => undefined }))
vi.mock('./use-catalogs', () => ({ useCatalogs: () => TEST_CATALOGS }))
vi.mock('@/hooks/use-settings', () => ({ useSettings: () => ({ agents: DEFAULT_AGENTS, connections: DEFAULT_CONNECTIONS, loadout: [] }) }))

const { ModelPicker } = await import('./ModelPicker')
const { PermissionsMenu } = await import('./PermissionsMenu')

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const model = (id: string) =>
  text(renderToStaticMarkup(createElement(ModelPicker, { value: { provider: 'claude', model: id, effort: 'xhigh', fast: true }, permission: 'auto', onChange: () => {} })))
const permissions = (provider: 'claude' | 'codex', id: string) =>
  text(renderToStaticMarkup(createElement(TooltipProvider, null, createElement(PermissionsMenu, { value: 'ask', provider, model: id, onChange: () => {} }))))

describe('the composer’s buttons', () => {
  it('the model’s names only the options it has', () => {
    expect(model('claude-opus-5-5')).toBe('Opus 5.5 Extra high Fast')
    expect(model('claude-opus-4-6')).toBe('Opus 4.6 High')
    expect(model('claude-haiku-4-5')).toBe('Haiku 4.5')
  })
  it('the permissions’ is the agent’s own name for the mode', () => {
    expect(permissions('claude', 'claude-opus-5-5')).toBe('Ask first')
    expect(permissions('codex', 'gpt-6-sol')).toBe('Sandboxed')
  })
})
