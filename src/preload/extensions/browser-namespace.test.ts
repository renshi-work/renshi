import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

const bridge = vi.hoisted(() => ({ executeInMainWorld: vi.fn() }))
vi.mock('electron', () => ({ contextBridge: bridge }))

const { inExtension, pointBrowserAtChrome } = await import('./browser-namespace')

/**
 * Runs the function as `executeInMainWorld` does: its source alone, in a world of its own (here a fresh V8 context
 * whose globals are the fake namespaces), so a reference to anything outside it would throw.
 */
function runInWorld(globals: Record<string, unknown>) {
  runInNewContext(`(${pointBrowserAtChrome.toString()})()`, { ...globals, console })
}

describe("the `browser` namespace workaround (Chromium's own `browser`, which the library does not patch)", () => {
  it('points each of browser’s APIs at chrome’s, keeping what is the same', () => {
    const windows = { getAll: () => [] }
    const runtime = { id: 'vault' }
    const chrome = { windows, runtime, tabs: { query: () => [] } }
    const browser: Record<string, unknown> = { runtime }
    runInWorld({ chrome, browser })
    expect(browser.windows).toBe(windows)
    expect(browser.runtime).toBe(runtime)
    expect(browser.tabs).toBe(chrome.tabs)
    expect(Object.keys(browser).sort()).toEqual(['runtime', 'tabs', 'windows'])
  })

  it('does nothing without both namespaces, or when they are one', () => {
    expect(() => runInWorld({ chrome: { tabs: {} } })).not.toThrow()
    const same = { tabs: {} }
    runInWorld({ chrome: same, browser: same })
    expect(Object.keys(same)).toEqual(['tabs'])
  })

  it('goes on past an API it cannot replace', () => {
    const browser = Object.defineProperty({}, 'runtime', { value: { old: true }, configurable: false, enumerable: true }) as Record<string, unknown>
    const chrome = { runtime: { id: 'x' }, windows: {} }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    runInWorld({ chrome, browser })
    expect(browser.windows).toBe(chrome.windows)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('browser.runtime'))
    warn.mockRestore()
  })

  it('runs in extensions’ workers and pages only', () => {
    expect(inExtension('service-worker', undefined)).toBe(true)
    expect(inExtension('renderer', 'chrome-extension://abc/popup.html')).toBe(true)
    expect(inExtension('renderer', 'https://github.com/login')).toBe(false)
    expect(inExtension(undefined, undefined)).toBe(false)
    // Under Node (the tests) the preload's own run does nothing.
    expect(bridge.executeInMainWorld).not.toHaveBeenCalled()
  })
})
