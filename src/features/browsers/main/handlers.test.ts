import { describe, expect, it, vi } from 'vitest'
import type { BrowserId } from '../../../shared/core/ids'
import { browsersHandlers, type BrowsersHandlersDeps } from './handlers'
import type { SessionBrowsers } from './session-browsers'
import type { WorkspaceBrowser } from './workspace-browser'

const B1 = 'b1' as BrowserId

function setup() {
  const tab = { reload: vi.fn(async () => {}), back: vi.fn(async () => {}) }
  const tabs = { open: vi.fn(() => ({ id: 't2' })), close: vi.fn(), select: vi.fn() }
  const browser = { id: B1, current: () => tab, tabs, historyVisits: vi.fn(() => ({ visits: [] })) } as unknown as WorkspaceBrowser
  const session = { open: vi.fn(() => ({ id: B1 })), close: vi.fn(), rename: vi.fn(), setDriver: vi.fn() } as unknown as SessionBrowsers
  const deps: BrowsersHandlersDeps = {
    sessionBrowsers: () => session,
    find: (id) => (id === B1 ? { browser, session } : undefined),
    show: vi.fn(),
    setBounds: vi.fn(),
    setDevtoolsBounds: vi.fn(),
    setHidden: vi.fn(),
    setFullScreen: vi.fn(),
    snapshot: vi.fn(async () => null),
    clearIdentity: vi.fn(async () => {}),
    track: vi.fn()
  }
  return { handlers: browsersHandlers(deps), deps, session, browser, tab, tabs }
}

describe('browsersHandlers', () => {
  it('opens in the session and acts on a browser by its id alone', async () => {
    const { handlers, session, tabs, tab } = setup()
    expect(await handlers.open('s1', { kind: 'private', url: 'https://shop.test' })).toBe(B1)
    expect(session.open).toHaveBeenCalledWith({ kind: 'private', identity: undefined, url: 'https://shop.test' })
    // The new tab's id: the panel's address bar takes the caret once that tab's bar is mounted.
    expect(await handlers.newTab(B1, 'https://shop.test/a', true)).toBe('t2')
    expect(tabs.open).toHaveBeenCalledWith('https://shop.test/a', { typed: true, background: true })
    await handlers.reload(B1)
    expect(tab.reload).toHaveBeenCalled()
    await handlers.setDriver(B1, null)
    expect(session.setDriver).toHaveBeenCalledWith(B1, null)
  })

  it('opens a site view as a named identity browser, and counts it', async () => {
    const { handlers, session, deps } = setup()
    await handlers.open('s1', { kind: 'identity', identity: 'admin', url: 'https://mail.test/', name: 'Tidemail', view: 'v1' })
    expect(session.open).toHaveBeenCalledWith({ kind: 'identity', identity: 'admin', url: 'https://mail.test/', name: 'Tidemail', numbered: true })
    expect(deps.track).toHaveBeenCalledWith('site_view_opened', {})
  })

  it('refuses a closed browser, except closing it, and only logs a failed page action', async () => {
    const { handlers, tab } = setup()
    const gone = 'b9' as BrowserId
    await expect(async () => handlers.rename(gone, 'x')).rejects.toThrow('That browser is closed.')
    await expect(async () => handlers.closeTab(gone, 't1')).rejects.toThrow('That browser is closed.')
    await handlers.close(gone)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    tab.back.mockRejectedValueOnce(new Error('ERR_FAILED'))
    await handlers.back(B1)
    expect(warn).toHaveBeenCalledWith('Browser action failed:', 'ERR_FAILED')
    warn.mockRestore()
  })

  it('passes the full screen on and counts entering it, not leaving', async () => {
    const { handlers, deps } = setup()
    await handlers.setFullScreen(true)
    await handlers.setFullScreen(false)
    expect(deps.setFullScreen).toHaveBeenNthCalledWith(1, true)
    expect(deps.setFullScreen).toHaveBeenNthCalledWith(2, false)
    expect(deps.track).toHaveBeenCalledTimes(1)
    expect(deps.track).toHaveBeenCalledWith('browser_full_screen', {})
  })

  it('counts the history view being opened, not each search in it', async () => {
    const { handlers, deps } = setup()
    await handlers.historyVisits(B1, 'project', '', true)
    await handlers.historyVisits(B1, 'project', 'shop', false)
    expect(deps.track).toHaveBeenCalledTimes(1)
    expect(deps.track).toHaveBeenCalledWith('history_opened', { scope: 'project' })
  })
})
