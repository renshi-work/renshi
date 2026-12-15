import { caretScript } from '../../shared/core/caret'
import type { AppCommand } from '../../shared/core/commands'

/** What this reads of a `WebFrameMain`. */
interface Frame {
  parent: unknown
  executeJavaScript(code: string): Promise<unknown>
}
/** What this reads of a `WebContents`. */
interface Contents {
  focusedFrame: Frame | null
  mainFrame: Frame
}
/** What this reads of Electron's `Input`. */
interface Key {
  type: string
  key: string
  meta: boolean
  control: boolean
  alt: boolean
  shift: boolean
}

type Offset = 1 | -1

/** A frame that cannot answer (its scripts are off, it hangs) gives the key to the chats after this. */
const ANSWER_MS = 300
/** The menu's press and the field's of one key arrive within this. */
const SAME_PRESS_MS = 150

/**
 * ⌘← / ⌘→ (macOS, `CHAT_ARROWS`) while the keyboard is in a document the window's own script cannot read: a browser's
 * page, or a frame inside the window (an app's view, an artifact's PDF). The rule is `caretField`'s: the caret's in a
 * field that holds text, else the chats'.
 *
 * The menu may take the press before the page sees it or never see it, a field having used it: an empty field changes
 * chat from whichever comes first (`menu`, `input`), once.
 */
export function createChatArrows({ ours, send, now = Date.now }: {
  /** The app window's contents. */
  ours: () => Contents | undefined
  send: (command: AppCommand) => void
  now?: () => number
}) {
  let last = { offset: 0, at: -Infinity }

  /** The focused frame to ask; null when the focus is in the window's own document, which App asks itself. */
  const frameOf = (contents: Contents): Frame | null => {
    const focused = contents.focusedFrame
    if (contents !== ours()) return focused ?? contents.mainFrame
    return focused?.parent ? focused : null
  }
  const ask = (frame: Frame, move?: Offset): Promise<unknown> =>
    Promise.race([
      frame.executeJavaScript(caretScript(move)).catch(() => 'none'),
      new Promise((resolve) => setTimeout(resolve, ANSWER_MS, 'none'))
    ])
  // `arrow` from a frame of the window: App still checks that no dialog or menu is open. A page's field is its own
  // business, whatever the window's document last had focused.
  const change = (contents: Contents, offset: Offset) =>
    send({ type: 'cycle-chat', offset, ...(contents === ours() && { arrow: true as const }) })
  const changeOnce = (contents: Contents, offset: Offset) => {
    const at = now()
    if (last.offset === offset && at - last.at < SAME_PRESS_MS) return
    last = { offset, at }
    change(contents, offset)
  }

  return {
    /** The menu's command, with the contents that have the keyboard; false when App is to run it. */
    menu(offset: Offset, focused: Contents | null | undefined): boolean {
      const frame = focused && frameOf(focused)
      if (!frame) return false
      void ask(frame, offset).then((field) => {
        if (field === 'empty') changeOnce(focused, offset)
        else if (field !== 'text') change(focused, offset)
      })
      return true
    },
    /** A key about to reach `contents`: one an empty field may use up. */
    input(contents: Contents, key: Key): void {
      if (key.type !== 'keyDown' || !key.meta || key.control || key.alt || key.shift) return
      if (key.key !== 'ArrowLeft' && key.key !== 'ArrowRight') return
      const frame = frameOf(contents)
      const offset = key.key === 'ArrowRight' ? 1 : -1
      if (frame) void ask(frame).then((field) => field === 'empty' && changeOnce(contents, offset))
    }
  }
}
