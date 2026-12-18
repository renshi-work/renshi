import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/clients', () => ({ systemClient: { setEditorKeys: vi.fn() } }))
const { EditorKeys } = await import('./editor-keys')

function keys(focused = true) {
  const host = { tell: vi.fn(), focusInFrame: vi.fn(() => focused) }
  return { host, keys: new EditorKeys(host) }
}
const frame = () => ({ post: vi.fn() })

describe('EditorKeys', () => {
  it("tells main the focused frame's claim, once per change, and none once it says []", () => {
    const { host, keys: k } = keys()
    const a = frame()
    k.claim(a, ['bold', 'ask'])
    k.claim(a, ['bold', 'ask'])
    k.claim(a, [])
    expect(host.tell.mock.calls).toEqual([[['bold', 'ask']], [[]]])
  })

  it('refuses a claim while the focus is not in a frame', () => {
    const { host, keys: k } = keys(false)
    k.claim(frame(), ['ask'])
    expect(host.tell).not.toHaveBeenCalled()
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
