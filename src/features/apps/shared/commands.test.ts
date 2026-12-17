import { describe, expect, it } from 'vitest'
import { commandKeys, parseCommandKey, pressedStep } from './commands'

const press = (key: string, mods: Partial<Record<'shiftKey' | 'metaKey' | 'ctrlKey' | 'altKey', boolean>> = {}) => ({ key, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...mods })

describe("a command's keys", () => {
  it('are one key with shift or not, or two in a row, written the one way', () => {
    expect(parseCommandKey('e')).toBe('e')
    expect(parseCommandKey('E')).toBe('e')
    expect(parseCommandKey('Shift+U')).toBe('shift+u')
    expect(parseCommandKey('#')).toBe('#')
    expect(parseCommandKey('?')).toBe('?')
    expect(parseCommandKey('/')).toBe('/')
    expect(parseCommandKey('+')).toBe('+')
    expect(parseCommandKey('Enter')).toBe('enter')
    expect(parseCommandKey('return')).toBe('enter')
    expect(parseCommandKey('Escape')).toBe('esc')
    expect(parseCommandKey('ArrowUp')).toBe('up')
    expect(parseCommandKey('shift+enter')).toBe('shift+enter')
    expect(parseCommandKey(' g   i ')).toBe('g i')
  })

  it('never have mod, ctrl or alt (Renshi’s), nor anything else they cannot be', () => {
    for (const key of ['mod+k', 'cmd+e', 'ctrl+e', 'alt+x', 'option+x', 'shift+ctrl+e', 'meta+a', '', ' ', 'g i k', 'tab', 'f1', 'shift+/', 'shift+1', 'shift+shift+a', 'banana'])
      expect(parseCommandKey(key), key).toBeNull()
  })

  it('come as one or several, checked, without repeats, at most four', () => {
    expect(commandKeys(undefined)).toEqual([])
    expect(commandKeys('enter')).toEqual(['enter'])
    expect(commandKeys(['enter', 'o', 'O', 'mod+o'])).toEqual(['enter', 'o'])
    expect(commandKeys(['a', 'b', 'c', 'd', 'e'])).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('a key pressed', () => {
  it('reads as a step of the grammar', () => {
    expect(pressedStep(press('e'))).toBe('e')
    expect(pressedStep(press('E'))).toBe('e')
    expect(pressedStep(press('U', { shiftKey: true }))).toBe('shift+u')
    expect(pressedStep(press('#', { shiftKey: true }))).toBe('#')
    expect(pressedStep(press('?', { shiftKey: true }))).toBe('?')
    expect(pressedStep(press('Enter'))).toBe('enter')
    expect(pressedStep(press('ArrowDown', { shiftKey: true }))).toBe('shift+down')
    expect(pressedStep(press(' '))).toBe('space')
  })

  it('is none with ⌘, Ctrl or Alt, nor for Shift, Tab or a function key', () => {
    expect(pressedStep(press('e', { metaKey: true }))).toBeNull()
    expect(pressedStep(press('e', { ctrlKey: true }))).toBeNull()
    expect(pressedStep(press('e', { altKey: true }))).toBeNull()
    expect(pressedStep(press('Shift', { shiftKey: true }))).toBeNull()
    expect(pressedStep(press('Tab'))).toBeNull()
    expect(pressedStep(press('F1'))).toBeNull()
  })
})
