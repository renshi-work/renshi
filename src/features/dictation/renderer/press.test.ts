import { describe, expect, it } from 'vitest'
import { createPressReader, HOLD_MS, type ShortcutMode } from './press'

/** Runs presses against a reader that keeps `on` as the actions would. */
function run(mode: ShortcutMode, presses: Array<['down'] | ['up', number] | ['toggle']>) {
  const read = createPressReader()
  let on = false
  return presses.map(([press, heldMs]) => {
    const action = read(mode, { press, heldMs }, on)
    if (action === 'start') on = true
    if (action === 'finish') on = false
    return action
  })
}

describe('createPressReader', () => {
  it('auto: a short press toggles, the next one finishes', () => {
    expect(run('auto', [['down'], ['up', 120], ['down'], ['up', 90]])).toEqual(['start', null, 'finish', null])
  })
  it('auto: a long press is hold-to-talk', () => {
    expect(run('auto', [['down'], ['up', HOLD_MS + 200]])).toEqual(['start', 'finish'])
  })
  it('tap: every press toggles, releases do nothing', () => {
    expect(run('tap', [['down'], ['up', 2000], ['down'], ['up', 10]])).toEqual(['start', null, 'finish', null])
  })
  it('hold: talks while held, whatever the length', () => {
    expect(run('hold', [['down'], ['up', 50], ['down'], ['up', 5000]])).toEqual(['start', 'finish', 'start', 'finish'])
  })
  it('a press while listening (the mic or the menu started it) finishes, whatever the mode; its release does nothing', () => {
    for (const mode of ['auto', 'tap', 'hold'] as const) {
      const read = createPressReader()
      expect(read(mode, { press: 'down' }, true)).toBe('finish')
      expect(read(mode, { press: 'up', heldMs: 400 }, false)).toBeNull()
    }
  })
  it('a release after dictation ended by itself does nothing', () => {
    const read = createPressReader()
    expect(read('auto', { press: 'down' }, false)).toBe('start')
    expect(read('auto', { press: 'up', heldMs: 900 }, false)).toBeNull()
  })
  it('the menu and the palette toggle', () => {
    expect(run('hold', [['toggle'], ['toggle']])).toEqual(['start', 'finish'])
  })
})
