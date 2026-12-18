import { describe, expect, it, vi } from 'vitest'
import { IS_MAC } from '../../../../shared/core/platform'
import { FrameEditorKeys } from './editor-keys'

function make(focus = { on: true }) {
  const tell = vi.fn()
  return { tell, keys: new FrameEditorKeys({ tell, hasFocus: () => focus.on }), focus }
}
const press = (key: string, patch: object = {}) => ({
  key,
  metaKey: IS_MAC,
  ctrlKey: !IS_MAC,
  altKey: false,
  shiftKey: false,
  defaultPrevented: false,
  isComposing: false,
  isTrusted: true,
  preventDefault: vi.fn(),
  ...patch
})

describe('FrameEditorKeys', () => {
  it("claims a focused mail editor's keys, and none once it blurs", () => {
    const { tell, keys } = make()
    const blur = keys.focusEditor({ keys: ['bold', 'ask'], run: () => true })
    blur()
    expect(tell.mock.calls).toEqual([[['bold', 'ask']], [[]]])
  })

  it("claims the page's ⌘J only while the frame has the focus", () => {
    const { tell, keys, focus } = make({ on: false })
    keys.claimPage({ keys: ['ask'], run: () => true })
    expect(tell).not.toHaveBeenCalled()
    focus.on = true
    keys.update()
    focus.on = false
    keys.update()
    expect(tell.mock.calls).toEqual([[['ask']], [[]]])
  })

  it('gives ⌘J to the editor with the caret first, else to the page', () => {
    const { keys } = make()
    const page = vi.fn(() => true)
    const editor = vi.fn(() => true)
    keys.claimPage({ keys: ['ask'], run: page })
    const blur = keys.focusEditor({ keys: ['bold', 'ask'], run: editor })
    const e = press('j')
    keys.keydown(e)
    expect(editor).toHaveBeenCalledWith('ask')
    expect(page).not.toHaveBeenCalled()
    expect(e.preventDefault).toHaveBeenCalled()
    blur()
    expect(keys.run('ask')).toBe(true)
    expect(page).toHaveBeenCalledTimes(1)
    // A mail editor without `ask` leaves ⌘J to the page.
    keys.focusEditor({ keys: ['bold'], run: editor })
    keys.run('ask')
    expect(page).toHaveBeenCalledTimes(2)
  })

  it('leaves other keys, a prevented one and a relayed one alone', () => {
    const { keys } = make()
    const run = vi.fn(() => true)
    keys.focusEditor({ keys: ['ask'], run })
    for (const e of [press('k'), press('j', { shiftKey: true }), press('j', { defaultPrevented: true }), press('j', { isTrusted: false })]) keys.keydown(e)
    expect(run).not.toHaveBeenCalled()
    expect(keys.run('bold')).toBe(false)
  })
})
