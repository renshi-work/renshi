import { describe, expect, it, vi } from 'vitest'
import { guardClose, Leaving, type LeavingHost } from './leaving'

function setup(stuck: LeavingHost['stuck'] = async () => 'leave') {
  const timers: (() => void)[] = []
  const host = { ask: vi.fn(), show: vi.fn(), stuck: vi.fn(stuck), setTimeout: (fn: () => void) => timers.push(fn) }
  const leaving = new Leaving(host)
  return { leaving, host, late: () => timers.shift()!() }
}
const settled = () => new Promise((resolve) => setImmediate(resolve))

describe('leaving a window', () => {
  it('asks nothing when no file has unsaved edits', async () => {
    const { leaving, host } = setup()
    expect(leaving.free).toBe(true)
    expect(await leaving.mayLeave()).toBe(true)
    expect(host.ask).not.toHaveBeenCalled()
  })

  it('waits for the answer, however long the user takes, and a second try is the same question', async () => {
    const { leaving, host, late } = setup()
    leaving.setUnsaved(true)
    const first = leaving.mayLeave()
    leaving.heard(1)
    late()
    const second = leaving.mayLeave()
    expect(host.ask.mock.calls).toEqual([[1], [1]])
    leaving.heard(1)
    late()
    await settled()
    expect(host.stuck).not.toHaveBeenCalled()
    leaving.answer(1, false)
    expect([await first, await second]).toEqual([false, false])
    // Cancelled: the next try is a new question, and an answer to the old one says nothing.
    const third = leaving.mayLeave()
    leaving.answer(1, true)
    leaving.answer(2, true)
    expect(await third).toBe(true)
  })

  it('a page that does not answer never holds the window: the user leaves it, or waits and is asked again', async () => {
    const choices: ('wait' | 'leave')[] = ['wait', 'leave']
    const { leaving, host, late } = setup(async () => choices.shift()!)
    leaving.setUnsaved(true)
    const may = leaving.mayLeave()
    late()
    await settled()
    expect(host.stuck).toHaveBeenCalledTimes(1)
    late()
    expect(await may).toBe(true)
    expect(leaving.free).toBe(true)
  })

  it('finds out, asked again, that the page stopped answering after it heard', async () => {
    const { leaving, host, late } = setup()
    leaving.setUnsaved(true)
    const first = leaving.mayLeave()
    leaving.heard(1)
    late()
    const second = leaving.mayLeave()
    late()
    expect([await first, await second]).toEqual([true, true])
    expect(host.stuck).toHaveBeenCalledTimes(1)
  })

  it('is not asked twice once the answer was to leave, until there are new edits', async () => {
    const { leaving } = setup()
    leaving.setUnsaved(true)
    const may = leaving.mayLeave()
    // What could not be saved is kept elsewhere: the page still has it.
    leaving.answer(1, true)
    expect(await may).toBe(true)
    expect(leaving.free).toBe(true)
    leaving.setUnsaved(false)
    leaving.setUnsaved(true)
    expect(leaving.free).toBe(false)
  })

  it('leaves when even the question about a stuck page cannot be asked', async () => {
    const { leaving, late } = setup(async () => Promise.reject(new Error('no dialog')))
    leaving.setUnsaved(true)
    const may = leaving.mayLeave()
    late()
    expect(await may).toBe(true)
  })

  it('a page that crashed or was replaced is not waited for', async () => {
    const { leaving } = setup()
    leaving.setUnsaved(true)
    const may = leaving.mayLeave()
    leaving.pageGone()
    expect(await may).toBe(true)
    expect(leaving.free).toBe(true)
  })
})

describe('the window’s close', () => {
  function closing(quitting = false) {
    const { leaving } = setup()
    let close!: (event: { preventDefault(): void }) => void
    const win = { on: (_: 'close', listener: typeof close) => void (close = listener), isDestroyed: () => false, close: vi.fn() }
    const app = { quitting: () => quitting, quit: vi.fn(), stayed: vi.fn() }
    guardClose(win, leaving, app)
    const event = { preventDefault: vi.fn() }
    return { leaving, win, app, event, close: () => close(event) }
  }

  it('goes at once with nothing unsaved', () => {
    const { close, event } = closing()
    close()
    expect(event.preventDefault).not.toHaveBeenCalled()
  })

  it('is held, then done as it was asked: the window closes, or the app quits', async () => {
    for (const quitting of [false, true]) {
      const { leaving, win, app, event, close } = closing(quitting)
      leaving.setUnsaved(true)
      close()
      expect(event.preventDefault).toHaveBeenCalled()
      // The page saved, or dropped, its edits before it answered.
      leaving.setUnsaved(false)
      leaving.answer(1, true)
      await settled()
      expect([win.close.mock.calls.length, app.quit.mock.calls.length]).toEqual(quitting ? [0, 1] : [1, 0])
    }
  })

  it('stays when the user cancels', async () => {
    const { leaving, win, app, close } = closing(true)
    leaving.setUnsaved(true)
    close()
    leaving.answer(1, false)
    await settled()
    expect(app.stayed).toHaveBeenCalled()
    expect(win.close).not.toHaveBeenCalled()
    expect(app.quit).not.toHaveBeenCalled()
  })

  it('only hides while a routine waits, nothing asked, but for a quit', () => {
    for (const quitting of [false, true]) {
      const { leaving } = setup()
      leaving.setUnsaved(true)
      let close!: (event: { preventDefault(): void }) => void
      const win = { on: (_: 'close', listener: typeof close) => void (close = listener), isDestroyed: () => false, close: vi.fn() }
      const app = { quitting: () => quitting, quit: vi.fn(), stayed: vi.fn(), hides: () => true, hide: vi.fn() }
      guardClose(win, leaving, app)
      const asked = vi.spyOn(leaving, 'mayLeave')
      const event = { preventDefault: vi.fn() }
      close(event)
      expect(event.preventDefault).toHaveBeenCalledOnce()
      expect([app.hide.mock.calls.length, asked.mock.calls.length]).toEqual(quitting ? [0, 1] : [1, 0])
    }
  })
})
