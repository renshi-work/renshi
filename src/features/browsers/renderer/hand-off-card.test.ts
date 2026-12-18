import '@/test-window-api'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import type { BrowserIdentity, IdentityExtension, SessionBrowser } from '../shared'

const ext = (name: string, more: Partial<IdentityExtension> = {}): IdentityExtension => ({
  id: 'a'.repeat(32),
  name,
  version: '1',
  source: { kind: 'store' },
  addedAt: 0,
  granted: [],
  ...more
})
const identities: BrowserIdentity[] = [
  { id: 'work', name: 'Work', createdAt: 0, extensions: [ext('1Password'), ext('React DevTools', { agents: true }), ext('Dark Reader', { off: true })] },
  { id: 'plain', name: 'Plain', createdAt: 0 }
]
// Settings are a store without a server side, which this static rendering asks for.
vi.mock('@/hooks/use-settings', () => ({ useSettings: () => ({ browserIdentities: identities }) }))

const { HandOffCard, handOffWords } = await import('./HandOffCard')

const C1 = 'c1' as ChatId
const browser = (more: Partial<SessionBrowser>): SessionBrowser => ({ id: 'b1' as BrowserId, kind: 'identity', identity: 'work', ordinal: 1, createdAt: 0, driver: C1, openedBy: 'user', ...more })
const settings = { browserIdentities: identities }

describe('the sign-in hand-off card (5c, 5d)', () => {
  it('asks to take the browser back, naming what the agent’s browser hides', () => {
    expect(handOffWords(browser({ handOff: { chat: C1, site: 'github.com' } }), settings)).toEqual({
      title: 'Sign in to github.com in Work',
      line: 'Take the browser back: 1Password shows again there.',
      action: 'Take back'
    })
    expect(handOffWords(browser({ identity: 'plain', handOff: { chat: C1 } }), settings)?.line).toBe('Take the browser back to sign in yourself.')
    expect(handOffWords(browser({ kind: 'private', identity: undefined, ordinal: 2, handOff: { chat: C1 } }), settings)?.title).toBe('Sign in in Private 2')
    expect(handOffWords(browser({}), settings)).toBeNull()
  })

  it('once taken, offers to give it back and go on', () => {
    expect(handOffWords(browser({ driver: undefined, handOff: { chat: C1, site: 'github.com', taken: true } }), settings)).toEqual({
      title: 'You have the Work browser',
      line: 'Sign in, then give it back. The agent goes on from there.',
      action: 'Give back and go on'
    })
  })

  it('shows only in the chat that asked', () => {
    const browsers = [browser({ handOff: { chat: C1, site: 'github.com' } }), browser({ id: 'b2' as BrowserId, ordinal: 2, handOff: { chat: 'c2' as ChatId } })]
    const html = renderToStaticMarkup(createElement(HandOffCard, { browsers, chatId: C1 }))
    expect(html).toContain('Sign in to github.com in Work')
    expect(html).not.toContain('Work 2')
    expect(html).toContain('aria-label="Dismiss"')
    expect(renderToStaticMarkup(createElement(HandOffCard, { browsers: undefined, chatId: C1 }))).toBe('')
  })
})
