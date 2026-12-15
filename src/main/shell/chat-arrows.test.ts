import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createChatArrows } from './chat-arrows'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const frame = (field: 'text' | 'empty' | 'none' | 'fails' | 'hangs', parent: unknown = null) => ({
  parent,
  executeJavaScript: vi.fn((_code: string): Promise<unknown> => {
    if (field === 'hangs') return new Promise(() => undefined)
    return field === 'fails' ? Promise.reject(new Error('gone')) : Promise.resolve(field)
  })
})
const key = { type: 'keyDown', key: 'ArrowRight', meta: true, control: false, alt: false, shift: false }

function setup() {
  const send = vi.fn()
  const main = frame('none')
  const window = { focusedFrame: main as ReturnType<typeof frame> | null, mainFrame: main }
  const arrows = createChatArrows({ ours: () => window, send })
  const page = (field: Parameters<typeof frame>[0]) => ({ focusedFrame: null, mainFrame: frame(field) })
  /** The window with the focus in an app's view, or an artifact's PDF. */
  const inView = (field: Parameters<typeof frame>[0]) => {
    window.focusedFrame = frame(field, main)
    return window
  }
  const settle = () => vi.advanceTimersByTimeAsync(300)
  return { arrows, send, window, page, inView, settle }
}

describe('⌘← / ⌘→ outside the window’s own document', () => {
  it('leaves the window’s own document to App', () => {
    const { arrows, window } = setup()
    expect(arrows.menu(1, window)).toBe(false)
    expect(arrows.menu(1, null)).toBe(false)
  })

  it('keeps moving the caret in a field with text, in a page and in an app’s view', async () => {
    const { arrows, send, page, inView, settle } = setup()
    for (const contents of [page('text'), inView('text')]) {
      expect(arrows.menu(-1, contents)).toBe(true)
      arrows.input(contents, { ...key, key: 'ArrowLeft' })
      await settle()
      expect((contents.focusedFrame ?? contents.mainFrame).executeJavaScript.mock.calls[0][0]).toMatch(/\(document, -1\)$/)
    }
    expect(send).not.toHaveBeenCalled()
  })

  it('changes chat anywhere else; from a view App still checks for an open dialog', async () => {
    const { arrows, send, page, inView, settle } = setup()
    arrows.menu(1, page('none'))
    await settle()
    arrows.menu(-1, inView('none'))
    await settle()
    expect(send.mock.calls).toEqual([[{ type: 'cycle-chat', offset: 1 }], [{ type: 'cycle-chat', offset: -1, arrow: true }]])
  })

  it('changes chat once from an empty field, whoever sees the key', async () => {
    const { arrows, send, page, inView, settle } = setup()
    for (const contents of [page('empty'), inView('empty')]) {
      for (const press of [[arrows.menu], [arrows.input], [arrows.menu, arrows.input]]) {
        send.mockClear()
        if (press.includes(arrows.input)) arrows.input(contents, key)
        if (press.includes(arrows.menu)) arrows.menu(1, contents)
        await settle()
        expect(send).toHaveBeenCalledTimes(1)
      }
    }
  })

  it('changes chat when the frame fails or never answers', async () => {
    const { arrows, send, page, settle } = setup()
    for (const field of ['fails', 'hangs'] as const) {
      send.mockClear()
      arrows.menu(1, page(field))
      await settle()
      expect(send).toHaveBeenCalledTimes(1)
    }
  })

  it('ignores other keys', async () => {
    const { arrows, send, page, window, settle } = setup()
    arrows.input(page('empty'), { ...key, shift: true })
    arrows.input(page('empty'), { ...key, key: 'a' })
    arrows.input(page('empty'), { ...key, type: 'keyUp' })
    arrows.input(window, key)
    await settle()
    expect(send).not.toHaveBeenCalled()
  })
})
