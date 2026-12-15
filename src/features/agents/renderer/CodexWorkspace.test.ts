import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { CodexWorkspaces } from '../shared'

vi.mock('./client', () => ({ agentsClient: { on: () => {}, codexWorkspaces: async () => ({ workspaces: [] }) } }))
vi.mock('@/lib/clients', () => ({ settingsClient: {} }))
vi.mock('@/lib/report', () => ({ ignore: () => {} }))

const { CodexWorkspace, failedLine, switchLine } = await import('./CodexWorkspace')
const { chosenWorkspace } = await import('./use-codex-workspaces')

const several: CodexWorkspaces = { current: 'p', workspaces: [{ id: 'p', name: 'Personal' }, { id: 'a', name: 'Acme Studio' }] }
const render = (state: CodexWorkspaces) => renderToStaticMarkup(createElement(CodexWorkspace, { state }))

describe('the Codex workspace', () => {
  it('is picked only when there are several', () => {
    expect(render(several)).toContain('Also changes the workspace Codex uses in your terminal.')
    expect(render({ ...several, workspaces: several.workspaces.slice(0, 1) })).toBe('')
    expect(render({ workspaces: [] })).toBe('')
    expect(render({ workspaces: [], needsVersion: '0.166.0' })).toContain('update Codex to 0.166 or newer')
  })

  it('is named over the models only when there are several, and only for Codex', () => {
    expect(chosenWorkspace('codex', several)).toBe('Personal')
    expect(chosenWorkspace('claude', several)).toBeUndefined()
    expect(chosenWorkspace('codex', { ...several, workspaces: several.workspaces.slice(0, 1) })).toBeUndefined()
  })

  it('says what a switch waits for', () => {
    expect(switchLine({ ...several, change: { to: 'a', step: 'waiting', turns: 1 } })).toBe('Switching to Acme Studio when 1 Codex chat finishes its turn.')
    expect(switchLine({ ...several, change: { to: 'a', step: 'waiting', turns: 2 } })).toBe('Switching to Acme Studio when 2 Codex chats finish their turns.')
    expect(switchLine({ ...several, change: { to: 'a', step: 'sign-in' } })).toBe('Acme Studio asks you to sign in. Finish in your browser, then come back here.')
    expect(switchLine({ ...several, change: { to: 'a', step: 'switching' } })).toBeUndefined()
  })

  it('says a switch did not work, where Codex is and why', () => {
    const state = { ...several, failed: { to: 'a', reason: 'The selected workspace is unavailable' } }
    expect(failedLine(state)).toBe('Could not switch to Acme Studio. Codex is still on Personal.')
    expect(render(state)).toContain('The selected workspace is unavailable')
    // Not while it is tried again.
    expect(render({ ...state, change: { to: 'a', step: 'switching' } })).not.toContain('Could not switch')
  })
})
