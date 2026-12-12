import { describe, expect, it } from 'vitest'
import { focusesComposer, type FocusTarget } from './composer-focus'

type Fake = FocusTarget<Fake>

const parents = new Map<Fake, Fake>()

/** A fake element: `matches` says which of the selector list's parts it is, `parent` its parent. */
function node(matches: string[] = [], parent: Fake | null = null): Fake {
  const self: Fake = {
    contains: (other) => {
      for (let at: Fake | null = other; at; at = parents.get(at) ?? null) if (at === self) return true
      return false
    },
    closest: (selectors) => {
      const parts = selectors.split(', ')
      return matches.some((m) => parts.includes(m)) ? self : (parent?.closest(selectors) ?? null)
    }
  }
  if (parent) parents.set(self, parent)
  return self
}

describe('focusesComposer', () => {
  const card = node()

  it('the card itself and the toolbar’s empty space focus the box', () => {
    expect(focusesComposer(card, card)).toBe(true)
    const toolbar = node([], card)
    expect(focusesComposer(toolbar, card)).toBe(true)
    expect(focusesComposer(node([], toolbar), card)).toBe(true)
  })

  it('the space around the text line focuses the box', () => {
    const wrapper = node([], card)
    expect(focusesComposer(wrapper, card)).toBe(true)
  })

  it('a control, or anything inside one, keeps its own click', () => {
    const toolbar = node([], card)
    const button = node(['button'], toolbar)
    expect(focusesComposer(button, card)).toBe(false)
    expect(focusesComposer(node([], node([], button)), card)).toBe(false)
    expect(focusesComposer(node(['[role="menuitem"]'], toolbar), card)).toBe(false)
    expect(focusesComposer(node(['a[href]'], toolbar), card)).toBe(false)
  })

  it('the editors and focusable rows keep the press', () => {
    const editor = node(['[contenteditable="true"]'], card)
    expect(focusesComposer(node([], editor), card)).toBe(false)
    const row = node(['[tabindex]:not([tabindex="-1"])'], card)
    expect(focusesComposer(node([], row), card)).toBe(false)
    const editingRow = node(['[role="listitem"]'], card)
    expect(focusesComposer(editingRow, card)).toBe(false)
  })

  it('a press in a picker’s popup, portalled out of the card, is left to the popup', () => {
    const popup = node()
    expect(focusesComposer(popup, card)).toBe(false)
    expect(focusesComposer(node([], popup), card)).toBe(false)
    expect(focusesComposer(node(['input'], popup), card)).toBe(false)
    expect(focusesComposer(node(['[role="switch"]', 'button'], popup), card)).toBe(false)
  })

  it('a focusable card, or a focusable element around it, does not count as a control', () => {
    const focusable = node(['[tabindex]:not([tabindex="-1"])'])
    expect(focusesComposer(node([], focusable), focusable)).toBe(true)
    const inner = node([], focusable)
    expect(focusesComposer(node([], inner), inner)).toBe(true)
  })
})
