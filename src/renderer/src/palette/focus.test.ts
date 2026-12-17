import { describe, expect, it, vi } from 'vitest'
import type { SessionMeta } from '../../../shared/core/sessions'
import { focusArea, focusLabel, focusOf, pageAddress, readPaletteFocus, type PaletteFocus } from './focus'

describe('focusOf', () => {
  it('reads what the workspace shows, else the chat', () => {
    expect(focusOf(null)).toEqual({ area: 'chat' })
    expect(focusOf('browser:b1')).toEqual({ area: 'browser', id: 'b1' })
    expect(focusOf('terminal')).toEqual({ area: 'terminal' })
    expect(focusOf('tab:artifacts')).toEqual({ area: 'document', tab: 'artifacts' })
    expect(focusOf('app:v1')).toEqual({ area: 'workspace', view: 'app:v1' })
  })
})

describe('pageAddress', () => {
  it('is the host and path, or Browser for what is no web page', () => {
    expect(pageAddress('http://localhost:5173/orders?id=1#top')).toBe('localhost:5173/orders')
    expect(pageAddress('https://example.com/')).toBe('example.com')
    expect(pageAddress('about:blank')).toBe('Browser')
    expect(pageAddress(undefined)).toBe('Browser')
  })
})

describe('focusLabel', () => {
  it('names the last part of the context line', () => {
    const label = (focus: unknown, names = {}) => focusLabel(focus as PaletteFocus, { chat: 'Chat 42', ...names })
    expect(label({ area: 'chat' })).toBe('Chat 42')
    expect(label({ area: 'browser', id: 'b1' }, { url: 'http://localhost:5173/orders' })).toBe('localhost:5173/orders')
    expect(label({ area: 'terminal' })).toBe('Terminal')
    expect(label({ area: 'document', tab: 'artifacts' })).toBe('Artifacts')
    expect(label({ area: 'workspace', view: 'app:v1' }, { view: 'Sales dashboard' })).toBe('Sales dashboard')
    expect(label({ area: 'workspace', view: 'app:gone' })).toBe('Workspace')
    expect(label({ area: 'app', place: 'p1' }, { page: 'Meridian arrival' })).toBe('Meridian arrival')
    expect(label({ area: 'app', place: 'p1' })).toBe('App')
  })
})

describe('focusArea', () => {
  it("ranks an app's page's commands first for its focus, else the focused area's rows", () => {
    expect(focusArea({ area: 'app', place: 'p1' })).toBe('page')
    expect(focusArea({ area: 'terminal' })).toBe('terminal')
  })
})

describe('readPaletteFocus', () => {
  const session = { id: 's1' } as SessionMeta
  const app = { place: 'p1', installation: 'mail-1' }
  /** Where Renshi's focus is: in the workspace (an app's frame there) or not. */
  const focusIn = (workspace: boolean) => vi.stubGlobal('document', { activeElement: { closest: () => (workspace ? {} : null) } })

  it("outside a session: the app's page on screen, else the chat's default", () => {
    focusIn(false)
    expect(readPaletteFocus(null, undefined, app)).toEqual({ area: 'app', place: 'p1', installation: 'mail-1' })
    expect(readPaletteFocus(null)).toEqual({ area: 'chat' })
  })

  it('in a session: the page when the keyboard is in the workspace, the chat when it is there', () => {
    focusIn(true)
    expect(readPaletteFocus(session, undefined, app)).toEqual({ area: 'app', place: 'p1', installation: 'mail-1' })
    focusIn(false)
    expect(readPaletteFocus(session, undefined, app)).toEqual({ area: 'chat' })
  })
})
