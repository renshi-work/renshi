import { describe, expect, it } from 'vitest'
import { debuggerLease, type LeasedPage } from './debugger-lease'

type Listener = (event: unknown, method: string, params: unknown, sessionId?: string) => void

/** A page whose debugger throws on a second attach, as Electron's does. */
function fakePage() {
  let attached = false
  const log: string[] = []
  const listeners = new Set<Listener>()
  const detachListeners = new Set<() => void>()
  let destroyed = false
  const page: LeasedPage = {
    isDestroyed: () => destroyed,
    debugger: {
      isAttached: () => attached,
      attach: () => {
        if (attached) throw new TypeError('Debugger is already attached to the target')
        attached = true
        log.push('attach')
      },
      detach: () => {
        attached = false
        log.push('detach')
      },
      sendCommand: async (method: string) => {
        log.push(method)
        return {}
      },
      on: ((name: string, l: Listener) => void (name === 'detach' ? detachListeners.add(l as never) : listeners.add(l))) as never,
      removeListener: ((name: string, l: Listener) => void (name === 'detach' ? detachListeners.delete(l as never) : listeners.delete(l))) as never
    }
  }
  const emit = (method: string, params: unknown, sessionId?: string) => [...listeners].forEach((l) => l({}, method, params, sessionId))
  const detachUnder = () => {
    attached = false
    for (const l of [...detachListeners]) l()
  }
  return { page, log, emit, listeners, detachListeners, destroy: () => void (destroyed = true), detachUnder }
}

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve))

describe('debuggerLease', () => {
  it('attaches once for every lease, and detaches on the turn after the last release', async () => {
    const { page, log } = fakePage()
    const browser = debuggerLease(page)
    const recorder = debuggerLease(page)
    await browser.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' })
    await recorder.send('Page.enable')
    expect(log).toEqual(['attach', 'Emulation.setTimezoneOverride', 'Page.enable'])
    recorder.release()
    await nextTurn()
    expect(page.debugger.isAttached()).toBe(true)
    browser.release()
    expect(page.debugger.isAttached()).toBe(true)
    await nextTurn()
    expect(log.at(-1)).toBe('detach')
  })

  it('keeps the debugger when a new lease comes before the detach runs', async () => {
    const { page, log } = fakePage()
    const first = debuggerLease(page)
    await first.send('Target.getTargetInfo')
    first.release()
    const second = debuggerLease(page)
    await nextTurn()
    await second.send('Page.enable')
    expect(log).toEqual(['attach', 'Target.getTargetInfo', 'Page.enable'])
  })

  it('attaches again when the session ended under a lease, and refuses commands after its release', async () => {
    const { page, log, detachUnder } = fakePage()
    const lease = debuggerLease(page)
    await lease.send('Page.enable')
    detachUnder()
    expect(lease.attached).toBe(false)
    await lease.send('Page.enable')
    expect(log.filter((l) => l === 'attach')).toHaveLength(2)
    lease.release()
    lease.release()
    await expect(lease.send('Page.enable')).rejects.toThrow('released')
  })

  it("removes a lease's listeners on release, and passes events with their session", async () => {
    const { page, emit, listeners } = fakePage()
    const lease = debuggerLease(page)
    const heard: [string, string | undefined][] = []
    lease.onEvent((method, _params, sessionId) => heard.push([method, sessionId]))
    const off = lease.onEvent(() => {})
    off()
    expect(listeners.size).toBe(1)
    emit('Page.frameNavigated', {})
    emit('Runtime.bindingCalled', {}, 'frame-1')
    lease.release()
    expect(listeners.size).toBe(0)
    expect(heard).toEqual([
      ['Page.frameNavigated', undefined],
      ['Runtime.bindingCalled', 'frame-1']
    ])
  })

  it('tells its holder when the session ends under it, until released', () => {
    const { page, detachUnder, detachListeners } = fakePage()
    const lease = debuggerLease(page)
    let ended = 0
    lease.onDetach(() => ended++)
    const off = lease.onDetach(() => ended++)
    off()
    detachUnder()
    expect(ended).toBe(1)
    lease.release()
    expect(detachListeners.size).toBe(0)
  })

  it('never detaches inside an event handler, nor a page that went away', async () => {
    const { page, log, emit } = fakePage()
    const lease = debuggerLease(page)
    await lease.send('Overlay.enable')
    lease.onEvent(() => lease.release())
    emit('Overlay.inspectModeCanceled', {})
    expect(log).not.toContain('detach')
    await nextTurn()
    expect(log.at(-1)).toBe('detach')

    const other = fakePage()
    const gone = debuggerLease(other.page)
    await gone.send('Page.enable')
    gone.release()
    other.destroy()
    await nextTurn()
    expect(other.log).not.toContain('detach')
  })
})
