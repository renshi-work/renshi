import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProviderId } from '../../../shared/core/agents'
import { DEFAULT_AGENTS, DEFAULT_CONNECTIONS, type AgentCatalog, type AgentCatalogs } from '../shared'
import { LOADING_CATALOGS, TEST_CATALOGS } from '../shared/testing/catalogs'

const { catalogs } = vi.hoisted(() => ({ catalogs: { now: undefined as unknown as AgentCatalogs } }))
vi.mock('./use-catalogs', () => ({ useCatalogs: () => catalogs.now, refreshCatalog: () => {} }))
vi.mock('./use-codex-workspaces', () => ({ useCodexWorkspaces: () => ({ workspaces: [] }), chosenWorkspace: () => undefined, refreshWorkspaces: () => {} }))
vi.mock('./use-providers', () => ({ useProviders: () => [] }))
vi.mock('@/hooks/use-settings', () => ({ useSettings: () => ({ agents: DEFAULT_AGENTS, connections: DEFAULT_CONNECTIONS, loadout: [] }) }))

const { ModelPicker } = await import('./ModelPicker')
const { CatalogError, CatalogLoading } = await import('./CatalogState')

const MODEL = 'a-model-id-far-too-long-for-a-narrow-composer'
const render = (narrow?: boolean, model = MODEL, more: { effort?: string; fast?: boolean; provider?: ProviderId } = {}) =>
  renderToStaticMarkup(
    createElement(ModelPicker, { value: { provider: 'claude', model, effort: 'medium', fast: false, ...more }, permission: 'ask', onChange: () => {}, narrow })
  )
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const failed = (error?: string): AgentCatalogs => ({ ...LOADING_CATALOGS, claude: { ...LOADING_CATALOGS.claude, state: 'failed', ...(error && { error }) } })

beforeEach(() => void (catalogs.now = TEST_CATALOGS))

describe('ModelPicker', () => {
  it('has the whole name in its button, cut on screen only in the composer', () => {
    expect(render(true)).toMatch(new RegExp(`<span class="[^"]*truncate[^"]*">${MODEL}</span>`))
    expect(render()).toContain(MODEL)
    expect(render()).not.toContain('truncate')
  })

  it('on the CLI’s default, says the list is loading, then that it could not be read', () => {
    catalogs.now = LOADING_CATALOGS
    expect(render(false, '')).toContain('aria-label="Model: loading"')
    expect(text(render(false, ''))).toBe('Loading models…')
    catalogs.now = failed()
    expect(render(false, '')).toContain('aria-label="Model: could not be read"')
    expect(text(render(false, ''))).toBe('No model')
  })

  it('with no model set, says DeepSeek runs its default once its list is read, even empty', () => {
    const empty: AgentCatalog = { state: 'live', models: [], complete: false, remembered: [] }
    catalogs.now = { ...LOADING_CATALOGS, deepseek: empty }
    const html = render(false, '', { provider: 'deepseek' })
    expect(text(html)).toBe('Default')
    expect(html).not.toContain('aria-label')
    expect(html).not.toContain('animate-spin')
    // Claude Code needs a model to send: still loading until one is set.
    catalogs.now = { ...LOADING_CATALOGS, claude: empty }
    expect(text(render(false, ''))).toBe('Loading models…')
    expect(render(false, '')).toContain('aria-label="Model: loading"')
  })

  it('keeps a picked model’s name while its list is read or failed, with a warning when it failed', () => {
    catalogs.now = { ...LOADING_CATALOGS, claude: { ...LOADING_CATALOGS.claude, remembered: [{ id: MODEL, label: 'Opus 9', efforts: [], fast: false, auto: true }] } }
    expect(text(render())).toBe('Opus 9')
    expect(render()).not.toContain('lucide-triangle-alert')
    catalogs.now = failed()
    expect(render()).toContain('lucide-triangle-alert')
  })
})

describe('a model no list describes', () => {
  it('shows no effort or Fast on its button, as none is sent', () => {
    catalogs.now = { ...TEST_CATALOGS, claude: { state: 'live', models: [], complete: false, remembered: [] } }
    expect(text(render(false, 'my-gateway-model', { effort: 'xhigh', fast: true }))).toBe('my-gateway-model')
  })
})

describe('the states of a list', () => {
  it('loading is a status', () => {
    expect(renderToStaticMarkup(createElement(CatalogLoading))).toContain('role="status"')
  })

  it('a failure says it in the agent’s words, with Try again and, where there is a Settings to go to, Configure', () => {
    const html = renderToStaticMarkup(createElement(CatalogError, { provider: 'codex', catalog: failed('codex app-server: 401 Unauthorized').claude, onConfigure: () => {} }))
    expect(html).toContain('role="alert"')
    expect(text(html)).toBe('Could not read Codex’s models codex app-server: 401 Unauthorized Try again Configure Codex')
    expect(text(renderToStaticMarkup(createElement(CatalogError, { provider: 'codex', catalog: failed().claude })))).toBe('Could not read Codex’s models Try again')
  })
})
