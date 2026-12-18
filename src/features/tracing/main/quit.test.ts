import { describe, expect, it, vi } from 'vitest'
import { quitFlush } from './quit'

function setup(active = true) {
  const tracing = { active: vi.fn(() => active), flush: vi.fn(async () => {}) }
  const quit = vi.fn()
  return { tracing, quit, guard: quitFlush(tracing, quit) }
}

const event = () => ({ preventDefault: vi.fn() })

describe('the flush before quitting', () => {
  it('holds the quit once, flushes 2 s at most, then quits again, and lets the second quit through', async () => {
    const { tracing, quit, guard } = setup()
    const first = event()
    guard.willQuit(first)
    expect(first.preventDefault).toHaveBeenCalledOnce()
    expect(tracing.flush).toHaveBeenCalledWith(2000)
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce())
    const second = event()
    guard.willQuit(second)
    expect(second.preventDefault).not.toHaveBeenCalled()
    expect(tracing.flush).toHaveBeenCalledOnce()
  })

  it('touches no turn before will-quit, so a quit cancelled at the unsaved-files question flushes nothing', async () => {
    const { tracing, quit, guard } = setup()
    // before-quit, then the user stays: no will-quit comes.
    expect(tracing.flush).not.toHaveBeenCalled()
    // The quit that goes through later still flushes.
    guard.willQuit(event())
    expect(tracing.flush).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce())
  })

  it("flushes once for an update and never holds the updater's own quit", async () => {
    const { tracing, quit, guard } = setup()
    await guard.beforeUpdate()
    expect(tracing.flush).toHaveBeenCalledOnce()
    const quitAndInstall = event()
    guard.willQuit(quitAndInstall)
    expect(quitAndInstall.preventDefault).not.toHaveBeenCalled()
    expect(tracing.flush).toHaveBeenCalledOnce()
    expect(quit).not.toHaveBeenCalled()
  })

  it('lets the quit through when nothing was traced', () => {
    const { tracing, guard } = setup(false)
    const e = event()
    guard.willQuit(e)
    expect(e.preventDefault).not.toHaveBeenCalled()
    expect(tracing.flush).not.toHaveBeenCalled()
  })
})
