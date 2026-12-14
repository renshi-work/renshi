import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BrowserRecorder, pointerInFrame, type CdpLease, type RecordedPage } from './recorder'

type Listener = (method: string, params: never, sessionId?: string) => void

/** A page whose debugger lease answers every command, and whose events the test sends. */
function fakePage(onEvaluate?: (expression: string, contextId?: number) => void) {
  let listener: Listener | undefined
  const sent: [string, Record<string, unknown> | undefined, string | undefined][] = []
  const leases = { taken: 0, released: 0 }
  const mice = new Set<Parameters<RecordedPage['on']>[1]>()
  const page: RecordedPage = {
    getURL: () => 'https://shop.test/',
    isDestroyed: () => false,
    on: (_event, l) => mice.add(l),
    off: (_event, l) => mice.delete(l)
  }
  const mouse = (type: 'mouseMove' | 'mouseLeave', x = 0, y = 0) => mice.forEach((l) => l({}, { type, x, y }))
  const lease = (): CdpLease => {
    leases.taken++
    return {
      attached: true,
      send: async <T>(method: string, params?: Record<string, unknown>, sessionId?: string) => {
        sent.push([method, params, sessionId])
        if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: 'script-1' } as T
        if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'main' } } } as T
        if (method === 'Page.createIsolatedWorld') return { executionContextId: 7 } as T
        if (method === 'Runtime.evaluate') onEvaluate?.(String(params?.expression), params?.contextId as number | undefined)
        return {} as T
      },
      onEvent: (l) => {
        listener = l
        return () => void (listener = undefined)
      },
      release: () => {
        leases.released++
        listener = undefined
      }
    }
  }
  const emit = (method: string, params: unknown, sessionId?: string) => listener?.(method, params as never, sessionId)
  const step = (kind: string, text: string, extra: object = {}) =>
    emit('Runtime.bindingCalled', { name: '__renshiRecord', payload: JSON.stringify({ kind, text, url: 'https://shop.test/', ...extra }) })
  return { page, lease, emit, step, sent, leases, mouse, mice }
}

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'renshi-recorder-'))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(1_000_000)
})
afterEach(() => {
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

describe('BrowserRecorder', () => {
  it('merges a key pressed again and again into one step, and drops an echo', async () => {
    const { page, lease, step } = fakePage()
    const recorder = new BrowserRecorder(page, lease, (id) => join(root, id), () => {}, () => {})
    await recorder.start()
    later(500)
    step('key', 'Press ArrowDown in listbox')
    later(200)
    step('key', 'Press ArrowDown in listbox')
    later(200)
    step('key', 'Press ArrowDown in listbox')
    later(500)
    step('click', 'Click "Pay"')
    later(20)
    step('click', 'Click "Pay"')
    later(5000)
    step('key', 'Press ArrowDown in listbox')
    const recording = await recorder.stop(null)
    expect(recording.steps.map((s) => s.text)).toEqual(['Press ArrowDown in listbox ×3', 'Click "Pay"', 'Press ArrowDown in listbox'])
  })

  it('lets a double-click replace the click of its first press', async () => {
    const { page, lease, step } = fakePage()
    const recorder = new BrowserRecorder(page, lease, (id) => join(root, id), () => {}, () => {})
    await recorder.start()
    later(300)
    step('click', 'Click "Row 3"')
    later(250)
    step('click', 'Double-click "Row 3"', { replaces: 'Click "Row 3"' })
    const recording = await recorder.stop(null)
    expect(recording.steps.map((s) => s.text)).toEqual(['Double-click "Row 3"'])
  })

  it('records what is still typed in a field when it stops, and writes recording.json', async () => {
    const flushed: number[] = []
    const fake = fakePage((expression, contextId) => {
      if (expression === 'globalThis.__renshiRecorderFlush?.()') {
        flushed.push(contextId!)
        fake.step('type', 'Type "blue shoes" in Search')
      }
    })
    const recorder = new BrowserRecorder(fake.page, fake.lease, (id) => join(root, id), () => {}, () => {})
    await recorder.start()
    fake.emit('Runtime.executionContextCreated', { context: { name: 'renshi-recorder', id: 7 } })
    later(400)
    fake.step('click', 'Click Search')
    const recording = await recorder.stop({ data: new Uint8Array([1]), ext: 'mp4' })
    expect(flushed).toEqual([7])
    expect(recording.steps.map((s) => s.text)).toEqual(['Click Search', 'Type "blue shoes" in Search'])
    expect(recording.video).toBe('video.mp4')
    expect(JSON.parse(readFileSync(join(recording.dir, 'recording.json'), 'utf8')).steps).toHaveLength(2)
  })

  it('counts page errors from this recording only', async () => {
    const { page, lease, emit } = fakePage()
    const progress = vi.fn()
    const recorder = new BrowserRecorder(page, lease, (id) => join(root, id), () => {}, progress)
    await recorder.start()
    emit('Runtime.consoleAPICalled', { type: 'error', timestamp: 1, args: [{ value: 'old' }] })
    emit('Runtime.consoleAPICalled', { type: 'error', timestamp: Date.now(), args: [{ value: 'Payment failed' }, { value: { code: 3 } }] })
    emit('Network.requestWillBeSent', { requestId: 'r1', request: { method: 'POST', url: 'https://shop.test/pay' } })
    emit('Network.responseReceived', { requestId: 'r1', response: { status: 500, url: 'https://shop.test/pay', statusText: 'Server Error' } })
    expect(recorder.progress.issues).toBe(2)
    const recording = await recorder.stop(null)
    expect(recording.issues.map((i) => i.text)).toEqual(['Console error: Payment failed {"code":3}', 'POST https://shop.test/pay → 500 Server Error'])
  })

  it('writes the video as its chunks arrive, in order, and names it at stop', async () => {
    const { page, lease } = fakePage()
    const recorder = new BrowserRecorder(page, lease, (id) => join(root, id), () => {}, () => {})
    await recorder.start()
    const first = recorder.appendVideo(new Uint8Array([1, 2]))
    const second = recorder.appendVideo(new Uint8Array([3]))
    await Promise.all([first, second])
    const recording = await recorder.stop({ ext: 'webm' })
    expect(recording.video).toBe('video.webm')
    expect([...readFileSync(join(recording.dir, 'video.webm'))]).toEqual([1, 2, 3])
    expect(existsSync(join(recording.dir, 'video.part'))).toBe(false)
    await expect(recorder.appendVideo(new Uint8Array([4]))).rejects.toThrow()
  })

  it('keeps the chunks on disk as the video when the encoder is gone (the window reloaded)', async () => {
    const { page, lease } = fakePage()
    const recorder = new BrowserRecorder(page, lease, (id) => join(root, id), () => {}, () => {})
    await recorder.start()
    // An MP4 starts with a box whose type is "ftyp".
    await recorder.appendVideo(new Uint8Array([0, 0, 0, 24, ...Buffer.from('ftypisom')]))
    const recording = await recorder.stop(null)
    expect(recording.video).toBe('video.mp4')
    expect(readFileSync(join(recording.dir, 'video.mp4')).subarray(4, 8).toString()).toBe('ftyp')
  })

  it("still takes an installed app's whole video at stop", async () => {
    const { page, lease } = fakePage()
    const recorder = new BrowserRecorder(page, lease, (id) => join(root, id), () => {}, () => {})
    await recorder.start()
    const recording = await recorder.stop({ data: new Uint8Array([9, 9]), ext: 'mp4' })
    expect([...readFileSync(join(recording.dir, 'video.mp4'))]).toEqual([9, 9])
  })

  it('sends where the pointer is on the frames, at most every 33 ms and always the last place, until it stops', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const { page, lease, emit, mouse, mice } = fakePage()
    const pointers: unknown[] = []
    const recorder = new BrowserRecorder(page, lease, (id) => join(root, id), () => {}, () => {}, (at) => pointers.push(at))
    await recorder.start()
    // Before the first frame there is nothing to place it on; the frame then places it.
    mouse('mouseMove', 100, 50)
    expect(pointers).toEqual([])
    emit('Page.screencastFrame', { sessionId: 1, data: '', metadata: { deviceWidth: 400, deviceHeight: 200, offsetTop: 0 } })
    expect(pointers).toEqual([{ x: 0.25, y: 0.25, size: 0.1 }])
    vi.advanceTimersByTime(40)
    mouse('mouseMove', 200, 100)
    mouse('mouseMove', 300, 100)
    mouse('mouseMove', 400, 200)
    expect(pointers).toHaveLength(2)
    vi.advanceTimersByTime(40)
    expect(pointers.slice(1)).toEqual([{ x: 0.5, y: 0.5, size: 0.1 }, { x: 1, y: 1, size: 0.1 }])
    vi.advanceTimersByTime(40)
    mouse('mouseLeave')
    expect(pointers.at(-1)).toBeNull()
    mouse('mouseMove', 10, 10)
    await recorder.stop(null)
    vi.advanceTimersByTime(100)
    expect(pointers).toHaveLength(4)
    expect(mice.size).toBe(0)
  })

  it('stops following the mouse when it is aborted', async () => {
    const { page, lease, mice } = fakePage()
    const recorder = new BrowserRecorder(page, lease, (id) => join(root, id), () => {}, () => {})
    await recorder.start()
    expect(mice.size).toBe(1)
    recorder.abort()
    expect(mice.size).toBe(0)
  })

  it('places the mouse on the frame, below its top offset, and nowhere off the page', () => {
    const area = { deviceWidth: 390, deviceHeight: 844, offsetTop: 44 }
    expect(pointerInFrame({ x: 195, y: 44 + 422 }, area)).toEqual({ x: 0.5, y: 0.5, size: 20 / 844 })
    expect(pointerInFrame({ x: 400, y: 100 }, area)).toBeNull()
    expect(pointerInFrame({ x: 10, y: 20 }, area)).toBeNull()
    expect(pointerInFrame({ x: 10, y: 20 }, { deviceWidth: 0, deviceHeight: 0, offsetTop: 0 })).toBeNull()
  })

  it('leaves no folder behind when it is aborted', async () => {
    const { page, lease } = fakePage()
    const recorder = new BrowserRecorder(page, lease, (id) => join(root, id), () => {}, () => {})
    await recorder.start()
    const dir = join(root, recorder.id)
    expect(existsSync(join(dir, 'frames'))).toBe(true)
    recorder.abort()
    expect(existsSync(dir)).toBe(false)
  })

  it('takes one debugger lease and releases it when it stops or is aborted', async () => {
    const stopped = fakePage()
    const recorder = new BrowserRecorder(stopped.page, stopped.lease, (id) => join(root, id), () => {}, () => {})
    await recorder.start()
    await recorder.stop(null)
    expect(stopped.leases).toEqual({ taken: 1, released: 1 })
    const aborted = fakePage()
    const other = new BrowserRecorder(aborted.page, aborted.lease, (id) => join(root, id), () => {}, () => {})
    await other.start()
    other.abort()
    other.abort()
    // Released once the recording's own CDP state is undone.
    await vi.waitFor(() => expect(aborted.leases).toEqual({ taken: 1, released: 1 }))
  })

  it("leaves alone the sessions another client of the debugger attached (the agent's own page session and its frames)", async () => {
    const { page, lease, emit, step, sent } = fakePage()
    const recorder = new BrowserRecorder(page, lease, (id) => join(root, id), () => {}, () => {})
    await recorder.start()
    // The agent's browser attaches the page itself, then its iframes under that session.
    emit('Target.attachedToTarget', { sessionId: 'agent', targetInfo: { type: 'page' } })
    emit('Target.attachedToTarget', { sessionId: 'agent-frame', targetInfo: { type: 'iframe' } }, 'agent')
    // The recording's own iframe, and one nested in it.
    emit('Target.attachedToTarget', { sessionId: 'frame', targetInfo: { type: 'iframe' } })
    emit('Target.attachedToTarget', { sessionId: 'nested', targetInfo: { type: 'iframe' } }, 'frame')
    emit('Runtime.executionContextCreated', { context: { name: 'renshi-recorder', id: 3 } }, 'agent-frame')
    emit('Runtime.bindingCalled', { name: '__renshiRecord', payload: JSON.stringify({ kind: 'click', text: 'Echo', url: '' }) }, 'agent')
    later(300)
    step('click', 'Click "Pay"')
    const recording = await recorder.stop(null)
    expect(recording.steps.map((s) => s.text)).toEqual(['Click "Pay"'])
    const sessionsOf = (method: string) => sent.filter(([m]) => m === method).map(([, params, session]) => session ?? params?.sessionId)
    expect(sessionsOf('Runtime.addBinding')).toEqual([undefined, 'frame', 'nested'])
    expect(sessionsOf('Target.detachFromTarget')).toEqual(['frame', 'nested'])
    expect(sent.some(([, , session]) => session === 'agent' || session === 'agent-frame')).toBe(false)
  })
})
