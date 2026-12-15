import { describe, expect, it, vi } from 'vitest'
import { loadErrorCode, loadWindowPage, onWindowReload } from './window-load'

const FAILED = "ERR_FAILED (-2) loading 'file:///Users/someone/dev/app/out/renderer/index.html'"

function electronError() {
  return Object.assign(new Error(FAILED), { code: 'ERR_FAILED', errno: -2, url: 'file:///Users/someone/dev/app/out/renderer/index.html' })
}

function setup(outcomes: Array<'ok' | 'fail'>, destroyedAfter = Infinity) {
  let calls = 0
  const window = { isDestroyed: () => calls >= destroyedAfter }
  const load = vi.fn(async () => {
    const outcome = outcomes[calls++]
    if (outcome === 'fail') throw electronError()
  })
  const report = vi.fn()
  const log = vi.fn()
  return { window, options: { load, report, log, delayMs: 0 }, load, report, log }
}

describe('loading the window page', () => {
  it('loads once when the first load works', async () => {
    const { window, options, load, report } = setup(['ok'])
    await loadWindowPage(window, options)
    expect(load).toHaveBeenCalledTimes(1)
    expect(report).not.toHaveBeenCalled()
  })

  it('retries once, and reports nothing when the retry works', async () => {
    const { window, options, load, report, log } = setup(['fail', 'ok'])
    await loadWindowPage(window, options)
    expect(load).toHaveBeenCalledTimes(2)
    expect(report).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
  })

  it('when both fail, resolves and reports once without the path', async () => {
    const { window, options, load, report, log } = setup(['fail', 'fail'])
    await expect(loadWindowPage(window, options)).resolves.toBeUndefined()
    expect(load).toHaveBeenCalledTimes(2)
    expect(report).toHaveBeenCalledTimes(1)
    const { message } = report.mock.calls[0][0] as Error
    expect(message).toBe('The window could not load its page: ERR_FAILED (-2)')
    expect(message).not.toMatch(/file:|Users|index\.html/)
    expect(log).toHaveBeenCalledTimes(1)
  })

  it('does nothing when the window is already gone', async () => {
    const { window, options, load, report } = setup(['ok'], 0)
    await loadWindowPage(window, options)
    expect(load).not.toHaveBeenCalled()
    expect(report).not.toHaveBeenCalled()
  })

  it('neither retries nor reports when the window closed during the load', async () => {
    const { window, options, load, report, log } = setup(['fail', 'fail'], 1)
    await expect(loadWindowPage(window, options)).resolves.toBeUndefined()
    expect(load).toHaveBeenCalledTimes(1)
    expect(report).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
  })
})

describe('the code of a failed load', () => {
  it('comes from the error fields, or else the message, never with the URL', () => {
    expect(loadErrorCode(electronError())).toBe('ERR_FAILED (-2)')
    expect(loadErrorCode(new Error(FAILED))).toBe('ERR_FAILED (-2)')
    expect(loadErrorCode(new Error("ERR_FILE_NOT_FOUND (-6) loading 'file:///x/index.html'"))).toBe('ERR_FILE_NOT_FOUND (-6)')
  })

  it('is generic for anything else', () => {
    expect(loadErrorCode(new Error('boom /Users/someone'))).toBe('ERR_UNKNOWN')
    expect(loadErrorCode(undefined)).toBe('ERR_UNKNOWN')
  })
})

describe('onWindowReload', () => {
  it('tells every new document of the window but its first one', () => {
    let navigated = () => {}
    const reloaded = vi.fn()
    onWindowReload({ on: (_event, listener) => (navigated = listener) }, reloaded)
    navigated()
    expect(reloaded).not.toHaveBeenCalled()
    navigated()
    navigated()
    expect(reloaded).toHaveBeenCalledTimes(2)
  })
})
