import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KEY_HINT_DELAY_MS, KEY_HINTS_IDLE, keyHintsStep, type KeyHintsEvent, type KeyHintsState } from './key-hints'

/** Drives the machine as the hook does: a timer started on entering pending, cleared on leaving it. */
function driver(mac: boolean) {
  let state: KeyHintsState = KEY_HINTS_IDLE
  let timer: ReturnType<typeof setTimeout> | undefined
  const send = (event: KeyHintsEvent) => {
    const before = state
    state = keyHintsStep(state, event, mac)
    if (before.phase !== 'pending' && state.phase === 'pending') timer = setTimeout(() => send({ type: 'timer' }), KEY_HINT_DELAY_MS)
    if (before.phase === 'pending' && state.phase !== 'pending') clearTimeout(timer)
  }
  const flags = (meta: boolean, ctrl: boolean) => ({ metaKey: meta, ctrlKey: ctrl })
  return {
    shown: () => state.phase === 'shown',
    down: (key: string, meta = false, ctrl = false, repeat = false) => send({ type: 'keydown', key, repeat, ...flags(meta, ctrl) }),
    up: (key: string, meta = false, ctrl = false) => send({ type: 'keyup', key, ...flags(meta, ctrl) }),
    pointer: (meta = false, ctrl = false) => send({ type: 'pointer', ...flags(meta, ctrl) }),
    blur: () => send({ type: 'blur' })
  }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('keyHintsStep', () => {
  it('shows the hints after ⌘ is held alone for 500 ms, not before', () => {
    const d = driver(true)
    d.down('Meta', true)
    vi.advanceTimersByTime(KEY_HINT_DELAY_MS - 1)
    expect(d.shown()).toBe(false)
    vi.advanceTimersByTime(1)
    expect(d.shown()).toBe(true)
  })

  it('a quick ⌘C never shows anything', () => {
    const d = driver(true)
    d.down('Meta', true)
    d.down('c', true)
    vi.advanceTimersByTime(2 * KEY_HINT_DELAY_MS)
    expect(d.shown()).toBe(false)
  })

  it('a pointer press during the wait cancels it', () => {
    const d = driver(false)
    d.down('Control', false, true)
    d.pointer(false, true)
    vi.advanceTimersByTime(2 * KEY_HINT_DELAY_MS)
    expect(d.shown()).toBe(false)
  })

  it('a key repeat neither restarts the wait nor starts one after a cancel', () => {
    const d = driver(true)
    d.down('Meta', true)
    vi.advanceTimersByTime(300)
    d.down('Meta', true, false, true)
    vi.advanceTimersByTime(200)
    expect(d.shown()).toBe(true)

    const e = driver(true)
    e.down('Meta', true)
    e.pointer(true)
    e.down('Meta', true, false, true)
    vi.advanceTimersByTime(2 * KEY_HINT_DELAY_MS)
    expect(e.shown()).toBe(false)
  })

  it('Shift during the wait keeps it (⌃⇧⇥ starts with the same hold)', () => {
    const d = driver(true)
    d.down('Control', false, true)
    d.down('Shift', false, true)
    vi.advanceTimersByTime(KEY_HINT_DELAY_MS)
    expect(d.shown()).toBe(true)
  })

  it('once shown, ⇥ or a digit keeps the hints, and the keyup hides them', () => {
    const d = driver(false)
    d.down('Control', false, true)
    vi.advanceTimersByTime(KEY_HINT_DELAY_MS)
    d.down('Tab', false, true)
    d.up('Tab', false, true)
    d.down('2', false, true)
    d.pointer(false, true)
    expect(d.shown()).toBe(true)
    d.up('Control')
    expect(d.shown()).toBe(false)
  })

  it('the trigger released before the delay shows nothing', () => {
    const d = driver(true)
    d.down('Meta', true)
    d.up('Meta')
    vi.advanceTimersByTime(2 * KEY_HINT_DELAY_MS)
    expect(d.shown()).toBe(false)
  })

  it('a blur hides them', () => {
    const d = driver(true)
    d.down('Meta', true)
    vi.advanceTimersByTime(KEY_HINT_DELAY_MS)
    d.blur()
    expect(d.shown()).toBe(false)
  })

  it('an event saying the trigger is up hides them (a swallowed keyup)', () => {
    const d = driver(true)
    d.down('Meta', true)
    vi.advanceTimersByTime(KEY_HINT_DELAY_MS)
    d.down('a')
    expect(d.shown()).toBe(false)

    const e = driver(true)
    e.down('Meta', true)
    vi.advanceTimersByTime(KEY_HINT_DELAY_MS)
    e.pointer()
    expect(e.shown()).toBe(false)
  })

  it('⌃ shows them on macOS too, ⊞ / Super does not elsewhere', () => {
    const mac = driver(true)
    mac.down('Control', false, true)
    vi.advanceTimersByTime(KEY_HINT_DELAY_MS)
    expect(mac.shown()).toBe(true)

    const other = driver(false)
    other.down('Meta', true)
    vi.advanceTimersByTime(KEY_HINT_DELAY_MS)
    expect(other.shown()).toBe(false)
  })
})
