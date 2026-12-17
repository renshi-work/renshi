import { beforeEach, describe, expect, it } from 'vitest'
import { imageError, imageStatus, PICTURES_MS, watchPages, type ImageEvent, type KeyInput, type MouseInput, type WatchedFrame } from './watch'

const PAGE = 'renshi-result://r1/a'
/** The same page shown again from a saved result: its pictures are judged. */
const AGAIN = 'renshi-result://r1/again'
const root: WatchedFrame = { url: 'file:///app/index.html', parent: null }

/** A window played by hand: what main hears, and what it says. */
function setup() {
  const heard: unknown[] = []
  const on: { mouse?: (m: MouseInput) => void; key?: (k: KeyInput) => void; shown?: (url: string, frame?: WatchedFrame) => void; failed?: (url: string) => void; image?: (url: string, event: ImageEvent, id: number) => void } = {}
  const state = { focused: null as WatchedFrame | null, zoom: 1, tick: undefined as (() => void) | undefined, later: [] as Array<[number, () => void]> }
  watchPages(
    {
      place: () => ({ x: 100, y: 50, zoom: state.zoom }),
      focusedFrame: () => state.focused,
      onMouse: (f) => (on.mouse = f),
      onKey: (f) => (on.key = f),
      onFrameShown: (f) => (on.shown = f),
      onFrameFailed: (f) => (on.failed = f),
      onImage: (f) => (on.image = f),
      later: (ms, run) => void state.later.push([ms, run]),
      every: (_ms, run) => {
        state.tick = run
        return () => (state.tick = undefined)
      }
    },
    { has: (url) => url === PAGE || url === AGAIN, isAddress: (url) => url.startsWith('renshi-result://'), judgesPictures: (url) => url === AGAIN },
    { input: (input) => heard.push(input), failed: (url, reason) => heard.push([url, reason]) }
  )
  return { heard, on: on as Required<typeof on>, state }
}
const key = (over: Partial<KeyInput> = {}): KeyInput => ({ type: 'keyDown', key: 'Enter', isAutoRepeat: false, isComposing: false, ...over })
const mouse = (over: Partial<MouseInput> = {}): MouseInput => ({ type: 'mouseDown', button: 'left', globalX: 300, globalY: 250, ...over })

describe('watchPages', () => {
  let t: ReturnType<typeof setup>
  let frame: { url: string; parent: WatchedFrame | null }
  beforeEach(() => {
    t = setup()
    frame = { url: PAGE, parent: root }
  })

  it('says nothing of the user while no page is loaded, nor of a frame that is no such page', () => {
    t.state.focused = frame
    t.on.shown('renshi-app://x/', { url: 'renshi-app://x/', parent: root })
    t.on.mouse(mouse())
    t.on.key(key())
    expect(t.heard).toEqual([])
    expect(t.state.tick).toBeUndefined()
  })

  it("gives the left button where it is on the window's page, zoom counted", () => {
    t.on.shown(PAGE, frame)
    t.on.mouse(mouse())
    t.state.zoom = 2
    t.on.mouse(mouse({ type: 'mouseUp' }))
    for (const other of [{ button: 'right' }, { type: 'mouseMove' }, { type: 'mouseWheel' }, { globalX: undefined }]) t.on.mouse(mouse(other))
    expect(t.heard).toEqual([
      { kind: 'press', x: 200, y: 200 },
      { kind: 'release', x: 100, y: 100 }
    ])
  })

  it('gives Enter, Space and Escape of the page with the keyboard, or of a frame inside it, and no other key', () => {
    t.on.shown(PAGE, frame)
    t.on.key(key())
    t.state.focused = root
    t.on.key(key())
    expect(t.heard).toEqual([])
    t.state.focused = frame
    for (const other of [{ key: 'a' }, { type: 'keyUp' }, { isAutoRepeat: true }, { isComposing: true }]) t.on.key(key(other))
    expect(t.heard).toEqual([])
    t.on.key(key({ key: ' ' }))
    t.state.focused = { url: 'about:blank', parent: frame }
    t.on.key(key())
    t.on.key(key({ key: 'Escape' }))
    expect(t.heard).toEqual([{ kind: 'key', url: PAGE }, { kind: 'key', url: PAGE }, { kind: 'escape', url: PAGE }])
  })

  it('says that a page whose address is not served any more did not load', () => {
    t.on.shown('renshi-result://r1/gone', { url: 'renshi-result://r1/gone', parent: root })
    expect(t.heard).toEqual([['renshi-result://r1/gone', 'load']])
    expect(t.state.tick).toBeUndefined()
  })

  it('says once that a page did not load, or that its process is gone, then rests', () => {
    t.on.failed(PAGE)
    t.on.failed('https://example.com/')
    t.on.shown(PAGE, frame)
    t.state.tick!()
    expect(t.heard).toEqual([[PAGE, 'load']])
    Object.defineProperty(frame, 'url', { get: () => { throw new Error('Render frame was disposed') } })
    t.state.tick!()
    expect(t.heard).toEqual([[PAGE, 'load'], [PAGE, 'crashed']])
    expect(t.state.tick).toBeUndefined()
  })

  /** Runs the timers due, as time passes. */
  const elapse = () => t.state.later.splice(0).forEach(([, run]) => run())
  const again = () => ({ url: AGAIN, parent: root })

  it('never judges the pictures of a fresh page: a failed icon while the gallery is slow fails nothing', () => {
    t.on.shown(PAGE, frame)
    for (const id of [1, 2, 3]) t.on.image(PAGE, 'started', id)
    t.on.image(PAGE, 'refused', 1)
    t.on.image(PAGE, 'refused', 2)
    t.on.image(PAGE, 'refused', 3)
    expect(t.state.later).toEqual([])
    expect(t.heard).toEqual([])
  })

  it('says a page shown again expired when every picture it asked for was refused, not before they all ended', () => {
    t.on.shown(AGAIN, again())
    for (const id of [1, 2, 3]) t.on.image(AGAIN, 'started', id)
    t.on.image(AGAIN, 'refused', 1)
    t.on.image(AGAIN, 'refused', 2)
    expect(t.state.later.map(([ms]) => ms)).toEqual([PICTURES_MS])
    elapse()
    expect(t.heard).toEqual([])
    t.on.image(AGAIN, 'refused', 3)
    elapse()
    expect(t.heard).toEqual([[AGAIN, 'expired']])
  })

  it('says one whose pictures were not reached is offline, and keeps one any of whose pictures loaded', () => {
    t.on.shown(AGAIN, again())
    t.on.image(AGAIN, 'started', 1)
    t.on.image(AGAIN, 'started', 2)
    t.on.image(AGAIN, 'refused', 1)
    t.on.image(AGAIN, 'unreachable', 2)
    elapse()
    expect(t.heard).toEqual([[AGAIN, 'offline']])
  })

  it('keeps a page shown again one of whose pictures loaded, before or after the lost ones', () => {
    t.on.shown(AGAIN, again())
    for (const id of [1, 2, 3]) t.on.image(AGAIN, 'started', id)
    t.on.image(AGAIN, 'refused', 1)
    t.on.image(AGAIN, 'loaded', 2)
    t.on.image(AGAIN, 'refused', 3)
    elapse()
    expect(t.heard).toEqual([])
  })

  it('reads an answered request: an expired address answers 401, 403, 404 or 410; a server failing is not reached', () => {
    expect([200, 304, 401, 403, 404, 410, 400, 429, 500, 503].map(imageStatus)).toEqual([
      'loaded',
      'loaded',
      'refused',
      'refused',
      'refused',
      'refused',
      'unreachable',
      'unreachable',
      'unreachable',
      'unreachable'
    ])
  })

  it('reads a failed request: a server refusing it, a cancelled one, an unreachable one', () => {
    expect(['net::ERR_BLOCKED_BY_ORB', 'net::ERR_BLOCKED_BY_RESPONSE', 'net::ERR_ABORTED', 'net::ERR_INTERNET_DISCONNECTED', 'net::ERR_NAME_NOT_RESOLVED'].map(imageError)).toEqual([
      'refused',
      'refused',
      'aborted',
      'unreachable',
      'unreachable'
    ])
  })
})
