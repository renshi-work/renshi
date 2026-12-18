import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/clients', () => ({ systemClient: { setEditorKeys: vi.fn() } }))
const { EditorKeys } = await import('./editor-keys')

function keys(focused = true) {
  const host = { tell: vi.fn(), hasFocus: vi.fn(() => focused) }
  return { host, keys: new EditorKeys(host) }
}
const frame = (focused = true) => {
  const made = { post: vi.fn(), has: focused, focused: () => made.has }
  return made
}

describe('EditorKeys', () => {
  it("tells main the focused frame's claim, once per change, and none once it says []", () => {
    const { host, keys: k } = keys()
    const a = frame()
    k.claim(a, ['bold', 'ask'])
    k.claim(a, ['bold', 'ask'])
    k.claim(a, [])
    expect(host.tell.mock.calls).toEqual([[['bold', 'ask']], [[]]])
  })

  it('refuses a claim while the window has no focus', () => {
    const { host, keys: k } = keys(false)
    k.claim(frame(), ['ask'])
    expect(host.tell).not.toHaveBeenCalled()
    expect(k.keys()).toEqual([])
  })

  it('refuses a claim from a frame that is not the focused one (a page in the background)', () => {
    const { host, keys: k } = keys()
    k.claim(frame(false), ['bold', 'ask'])
    expect(host.tell).not.toHaveBeenCalled()
    expect(k.keys()).toEqual([])
  })

  it('checks the focus again when the key comes: a frame that lost it unseen gets no key, and its claim goes', () => {
    const { host, keys: k } = keys()
    const a = frame()
    k.claim(a, ['ask'])
    // A press on a part of Renshi that takes no focus: the body has it, no `focusin` fired.
    a.has = false
    expect(k.route({ type: 'toggle-terminal' })).toBe(false)
    expect(a.post).not.toHaveBeenCalled()
    expect(k.keys()).toEqual([])
    expect(host.tell).toHaveBeenLastCalledWith([])
  })

  it('lets go of a claim whose frame no longer has the focus when asked to look again', () => {
    const { keys: k } = keys()
    const a = frame()
    k.claim(a, ['bold'])
    k.recheck()
    expect(k.keys()).toEqual(['bold'])
    a.has = false
    k.recheck()
    expect(k.keys()).toEqual([])
  })

  it('keeps the last frame to claim; an earlier one saying [] or closing leaves it', () => {
    const { keys: k } = keys()
    const a = frame()
    const b = frame()
    k.claim(a, ['bold'])
    k.claim(b, ['ask'])
    k.claim(a, [])
    k.release(a)
    expect(k.keys()).toEqual(['ask'])
    k.release(b)
    expect(k.keys()).toEqual([])
  })

  it('sends a menu command down to the frame claiming its key, and only then', () => {
    const { keys: k } = keys()
    const a = frame()
    expect(k.route({ type: 'toggle-sidebar' })).toBe(false)
    k.claim(a, ['ask'])
    expect(k.route({ type: 'toggle-sidebar' })).toBe(false)
    expect(k.route({ type: 'toggle-terminal' })).toBe(true)
    expect(a.post).toHaveBeenCalledWith({ type: 'editorKey', key: 'ask' })
    k.release()
    expect(k.route({ type: 'toggle-terminal' })).toBe(false)
  })
})
