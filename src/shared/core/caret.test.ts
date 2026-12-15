import { describe, expect, it, vi } from 'vitest'
import { caretScript, caretField, type CaretDocument } from './caret'

const none = { tagName: 'DIV', textContent: '', parentElement: null, querySelector: () => null }
const page = (activeElement: unknown) => {
  const modify = vi.fn()
  return { document: { activeElement, getSelection: () => ({ modify }) } as CaretDocument, modify }
}

describe('caretField', () => {
  it('moves the caret to the line\'s end or start in a field holding text', () => {
    for (const el of [
      { ...none, tagName: 'TEXTAREA', value: 'a' },
      { ...none, tagName: 'INPUT', type: 'search', value: 'a' },
      { ...none, isContentEditable: true, textContent: 'a' },
      { ...none, isContentEditable: true, querySelector: () => ({}) }
    ]) {
      const { document, modify } = page(el)
      expect(caretField(document, 1)).toBe('text')
      expect(caretField(document, -1)).toBe('text')
      expect(modify.mock.calls).toEqual([['move', 'right', 'lineboundary'], ['move', 'left', 'lineboundary']])
    }
  })

  it('leaves the key to the chats anywhere else', () => {
    for (const [el, is] of [
      [null, 'none'],
      [none, 'none'],
      [{ ...none, tagName: 'INPUT', type: 'checkbox', value: 'on' }, 'none'],
      [{ ...none, tagName: 'TEXTAREA', value: '' }, 'empty'],
      // The terminal's hidden field, after a paste.
      [{ ...none, tagName: 'TEXTAREA', className: 'xterm-helper-textarea', value: 'ls' }, 'empty'],
      [{ ...none, isContentEditable: true, textContent: ' \n' }, 'empty']
    ] as const) {
      const { document, modify } = page(el)
      expect(caretField(document, 1)).toBe(is)
      expect(modify).not.toHaveBeenCalled()
    }
  })

  it('only reads without a move', () => {
    const { document, modify } = page({ ...none, tagName: 'TEXTAREA', value: 'a' })
    expect(caretField(document)).toBe('text')
    expect(modify).not.toHaveBeenCalled()
  })

  it('reads the whole editor from inside it, and a field inside a shadow root', () => {
    const editor = { ...none, isContentEditable: true, textContent: 'text' }
    expect(caretField(page({ ...none, isContentEditable: true, parentElement: editor }).document, 1)).toBe('text')
    expect(caretField(page({ ...none, shadowRoot: { activeElement: { ...none, tagName: 'INPUT', value: 'a' } } }).document, 1)).toBe('text')
  })

  it('runs on its own as a script in a page', () => {
    const { document, modify } = page({ ...none, tagName: 'INPUT', type: 'text', value: 'a' })
    expect(new Function('document', `return ${caretScript(-1)}`)(document)).toBe('text')
    expect(modify).toHaveBeenCalledWith('move', 'left', 'lineboundary')
  })
})
