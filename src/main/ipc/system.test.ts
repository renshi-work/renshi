import { describe, expect, it, vi } from 'vitest'
import { systemHandlers, type AppPage, type SystemHandlersDeps } from './system'

function handlersWith(patch: Partial<SystemHandlersDeps> = {}) {
  let zoom = 1
  const page: AppPage = { getZoomLevel: () => zoom, setZoomLevel: vi.fn((level: number) => void (zoom = level)), undo: vi.fn(), redo: vi.fn() }
  const deps: SystemHandlersDeps = {
    providers: vi.fn(async () => []),
    checks: vi.fn(async () => ({}) as never),
    pick: vi.fn(async () => '/picked'),
    isImage: () => true,
    writeImage: vi.fn(async () => {}),
    readClipboardText: async () => 'copied',
    openExternal: vi.fn(async () => {}),
    appPage: () => page,
    setFindAvailable: vi.fn(),
    setSaveAvailable: vi.fn(),
    setEditorKeys: vi.fn(),
    leaving: () => null,
    track: vi.fn(),
    telemetry: () => ({ crashReports: true, usageData: true }),
    logError: vi.fn(),
    ...patch
  }
  return { handlers: systemHandlers(deps), deps, page }
}

describe('systemHandlers', () => {
  it('passes on only the menu keys there are, each once', () => {
    const { handlers, deps } = handlersWith()
    handlers.setEditorKeys(['ask', 'bold', 'ask', 'italic' as never])
    handlers.setEditorKeys('bold' as never)
    expect(deps.setEditorKeys).toHaveBeenNthCalledWith(1, ['bold', 'ask'])
    expect(deps.setEditorKeys).toHaveBeenNthCalledWith(2, [])
  })

  it('tells the interface what this build sends', async () => {
    const scope = { crashReports: true, usageData: false }
    const { handlers } = handlersWith({ telemetry: () => scope })
    await expect(handlers.telemetry()).resolves.toEqual(scope)
  })

  it("keeps the window's errors in the app log, nothing empty", () => {
    const { handlers, deps } = handlersWith()
    handlers.logError('TypeError: x is undefined')
    handlers.logError('')
    expect(deps.logError).toHaveBeenCalledTimes(1)
    expect(deps.logError).toHaveBeenCalledWith('TypeError: x is undefined')
  })

  it('opens only web links', async () => {
    const { handlers, deps } = handlersWith()
    await handlers.openExternal('https://renshi.work/docs')
    expect(deps.openExternal).toHaveBeenCalledWith('https://renshi.work/docs')
    await expect(handlers.openExternal('file:///etc/passwd')).rejects.toThrow('Only web links can be opened.')
    expect(deps.openExternal).toHaveBeenCalledTimes(1)
  })

  it('refuses to copy bytes that are not an image', async () => {
    const { handlers, deps } = handlersWith({ isImage: () => false })
    await expect(handlers.copyImage(new Uint8Array([1, 2]))).rejects.toThrow('That image could not be copied.')
    expect(deps.writeImage).not.toHaveBeenCalled()
  })

  it("zooms the app window's page by half steps, and back to 100%", () => {
    const { handlers, page } = handlersWith()
    handlers.zoomApp('in')
    expect(page.getZoomLevel()).toBe(1.5)
    handlers.zoomApp('out')
    handlers.zoomApp('out')
    expect(page.getZoomLevel()).toBe(0.5)
    handlers.zoomApp('reset')
    expect(page.getZoomLevel()).toBe(0)
  })

  it("gives undo and redo to the app window's page, and does nothing once it is gone", () => {
    const { handlers, page } = handlersWith()
    handlers.editHistory('undo')
    handlers.editHistory('redo')
    expect(page.undo).toHaveBeenCalledTimes(1)
    expect(page.redo).toHaveBeenCalledTimes(1)
    const closed = handlersWith({ appPage: () => null })
    expect(() => closed.handlers.editHistory('undo')).not.toThrow()
    expect(() => closed.handlers.zoomApp('in')).not.toThrow()
  })

  it('sends only the usage events and values the interface may send', () => {
    const { handlers, deps } = handlersWith()
    handlers.track({ event: 'onboarding_step_completed', step: 'name' } as never)
    handlers.track({ event: 'made_up', secret: 'x' } as never)
    expect(deps.track).toHaveBeenCalledTimes(1)
    expect(deps.track).toHaveBeenCalledWith('onboarding_step_completed', { step: 'name' })
  })

  it('picks a file or a folder, and checks with a fresh PATH only when asked', async () => {
    const { handlers, deps } = handlersWith()
    await handlers.pickFile()
    await handlers.pickFolder()
    expect(deps.pick).toHaveBeenNthCalledWith(1, 'file')
    expect(deps.pick).toHaveBeenNthCalledWith(2, 'folder')
    await handlers.checks()
    await handlers.checks(true)
    expect(deps.checks).toHaveBeenNthCalledWith(1, false)
    expect(deps.checks).toHaveBeenNthCalledWith(2, true)
  })
})
