import '@/test-window-api'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LinkBrowsers } from '@/lib/link-browsers'

const mocks = vi.hoisted(() => ({ openLink: vi.fn(async () => 'b1'), lastShown: vi.fn(() => 'b7'), settings: vi.fn() }))
vi.mock('./client', () => ({ browsersClient: { openLink: mocks.openLink } }))
vi.mock('@/hooks/use-settings', async (original) => ({ ...(await original<object>()), useSettings: mocks.settings }))

const { sessionChannel } = await import('@/commands/session-channel')
const { rememberShownBrowser } = await import('./browsers')
const { linkTargets, openLinkOn, useSessionLinkBrowsers } = await import('./link-browsers')
const identities = [{ id: 'w', name: 'Work' }, { id: 'p', name: 'Personal' }]
const LINK = 'https://mobbin.com'

beforeEach(() => vi.clearAllMocks())

describe('linkTargets', () => {
  it('lists Private then the identities, and sends a link to the one picked', () => {
    const open = vi.fn()
    const { all, chosen } = linkTargets({ linksOpenIn: { kind: 'main' }, identities }, open)
    expect(chosen).toBeNull()
    expect(all.map((b) => b.name)).toEqual(['Private', 'Work', 'Personal'])
    all[0].open(LINK)
    all[2].open(LINK)
    expect(open.mock.calls).toEqual([[LINK, { kind: 'private' }], [LINK, { kind: 'identity', identity: 'p' }]])
  })

  it('finds the one chosen; a file without the setting is the main browser, an identity that is gone Private', () => {
    const chosen = (linksOpenIn: Parameters<typeof linkTargets>[0]['linksOpenIn']) => linkTargets({ linksOpenIn, identities }, vi.fn()).chosen?.name
    expect(chosen(undefined)).toBeUndefined()
    expect(chosen({ kind: 'private', deleted: 'Admin' })).toBe('Private')
    expect(chosen({ kind: 'identity', identity: 'w' })).toBe('Work')
    expect(chosen({ kind: 'identity', identity: 'gone' })).toBe('Private')
  })
})

describe('openLinkOn', () => {
  it('asks main for a browser, the one shown last first, then shows it in the workspace', async () => {
    rememberShownBrowser('s1', 'b7' as never)
    const requests: unknown[] = []
    const off = sessionChannel.subscribe('s1', 'workspace', (request) => requests.push(request))
    openLinkOn('s1', LINK, { kind: 'identity', identity: 'w' })
    expect(mocks.openLink.mock.calls).toEqual([['s1', LINK, { kind: 'identity', identity: 'w' }, 'b7']])
    await vi.waitFor(() => expect(requests).toEqual([{ kind: 'show-browser', id: 'b1' }]))
    off()
  })
})

describe('useSessionLinkBrowsers', () => {
  function given(open?: (url: string) => void): LinkBrowsers {
    mocks.settings.mockReturnValue({ browserIdentities: identities, linksOpenIn: { kind: 'identity', identity: 'w' } })
    let value!: LinkBrowsers
    const Chat = () => {
      value = useSessionLinkBrowsers({ sessionId: 's1', open, onSettings: () => undefined })
      return null
    }
    renderToStaticMarkup(createElement(Chat))
    return value
  }

  it('gives a chat Renshi’s browser, and one with No profile none, whatever was chosen', () => {
    expect(given(() => undefined).renshi?.chosen?.name).toBe('Work')
    expect(given()).not.toHaveProperty('renshi')
  })
})
