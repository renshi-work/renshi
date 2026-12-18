import '@/test-window-api'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { BrowserIdentity, ExtensionView } from '../../../shared'

const settings = vi.hoisted(() => ({ value: {} as object }))
vi.mock('@/hooks/use-settings', () => ({ useSettings: () => settings.value }))

const { TooltipProvider } = await import('@renshi/design/components/tooltip')
const { ExtensionSettingsRow, AddingExtensionRow } = await import('./ExtensionSettingsRow')
const { ProjectBrowserIdentities } = await import('../../ProjectBrowserIdentities')
const { extensionRow } = await import('./extension-rows')

const OP = 'aeblfdkhhhdcdjpifhhbdiojplfjncoa'
const view = (over: Partial<ExtensionView> = {}): ExtensionView => ({
  id: OP,
  name: '1Password',
  version: '8.11.4',
  source: { kind: 'store' },
  addedAt: 1,
  status: 'on',
  can: [],
  gaps: [],
  popup: true,
  options: true,
  ...over
})
const noop = () => {}
const actions = { on: noop, agents: noop, pinned: noop, options: noop, checkUpdate: noop, review: noop, reload: noop, remove: noop }
const row = (v: ExtensionView) =>
  renderToStaticMarkup(createElement(TooltipProvider, null, createElement(ExtensionSettingsRow, { row: extensionRow(v, '/Users/sam'), gaps: v.gaps, identity: 'Work', actions })))
/** What a row reads, its tags and React's markers out. */
const text = (html: string) => html.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, '')

describe('a row on the identity’s page', () => {
  it('shows the pin, the gaps’ toggle and both switches (4a)', () => {
    const html = row(view({ pinned: true, gaps: [{ what: 'Unlocking with the 1Password app or Touch ID.', why: 'No app link.' }] }))
    expect(html).toContain('aria-label="Pinned to the toolbar"')
    expect(html).toContain('1 feature doesn’t work in Renshi')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toMatch(/<button(?=[^>]*aria-label="Agents can use 1Password")(?=[^>]*aria-checked="false")/)
    expect(html).not.toMatch(/<button(?=[^>]*aria-label="Agents can use 1Password")(?=[^>]*disabled="")/)
    expect(html).toMatch(/<button(?=[^>]*aria-label="1Password is on")(?=[^>]*aria-checked="true")/)
    expect(html).toContain('aria-label="1Password: more"')
  })

  it('locks the agents switch of one turned off (4k), offers Review for a waiting update', () => {
    const off = row(view({ off: true, status: 'off', agents: true }))
    expect(text(off)).toContain('8.11.4 · Off')
    expect(off).toMatch(/<button(?=[^>]*aria-label="Agents can use 1Password")(?=[^>]*disabled="")/)
    expect(row(view({ off: true, status: 'update-waits', pendingUpdate: { version: '9', asks: ['Read your bookmarks'] } }))).toContain('>Review</button>')
  })

  it('an unpacked one shows its folder and Reload', () => {
    const html = row(view({ source: { kind: 'unpacked', path: '/Users/sam/code/x' } }))
    expect(text(html)).toContain('Unpacked · ~/code/x')
    expect(html).toContain('Reload')
  })

  it('an adding has its progress and Cancel, no switches (4d)', () => {
    const html = renderToStaticMarkup(createElement(AddingExtensionRow, { name: 'Dark Reader', line: 'Adding · 0.4 of 1.1 MB', onCancel: noop }))
    expect(html).toContain('Adding · 0.4 of 1.1 MB')
    expect(html).toContain('Cancel')
    expect(html).not.toContain('role="switch"')
  })
})

describe('the project page’s Browser tab (6c)', () => {
  const ext = (id: string, name: string, flags: object = {}) => ({ id, name, version: '1', source: { kind: 'store' as const }, addedAt: 1, granted: [], ...flags })
  const identity = (id: string, name: string, extensions?: BrowserIdentity['extensions']): BrowserIdentity => ({ id, name, extensions }) as BrowserIdentity

  it('lists each identity’s extensions with what agents meet, or “No extensions”', () => {
    settings.value = {
      browserIdentities: [
        identity('work', 'Work', [ext('a'.repeat(32), '1Password'), ext('b'.repeat(32), 'Bitwarden', { off: true }), ext('c'.repeat(32), 'React DevTools', { agents: true })]),
        identity('staging', 'Client staging')
      ],
      projects: { '/p': { browserIdentities: [{ identity: 'work' }, { identity: 'staging' }] } }
    }
    const html = renderToStaticMarkup(createElement(ProjectBrowserIdentities, { cwd: '/p', onOpen: noop }))
    const order = ['React DevTools', 'Agents can use it', '1Password', 'Hidden from agents', 'Bitwarden', 'Off', 'Client staging', 'No extensions'].map((t) => html.indexOf(t))
    expect(order.every((at) => at >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })
})
