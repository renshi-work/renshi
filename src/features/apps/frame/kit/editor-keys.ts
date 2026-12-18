import type { EditorKey } from '../../../../shared/core/editor-keys'
import { IS_MAC } from '../../../../shared/core/platform'
import { kitPort } from './kit-port'
import { ignore } from '@/lib/report'

/** A claim on Renshi's menu keys: `run` takes the key, false when it has nothing to do with it now. */
export interface EditorKeyClaim {
  keys: readonly EditorKey[]
  run(key: EditorKey): boolean
}

/**
 * The menu keys the page claims while it has the focus (SDK 1.6, op `editorKeys`; Renshi hides its menu items, so ⌘B and
 * ⌘J reach the page): a focused mail editor claims `bold`, an editor with `ask` and a page with a screen context `ask`.
 * The one path for both keys: a pressed key (here, or sent down as `editorKey` when the menu took it anyway,
 * `runtime/frame-link.ts`) goes to the focused editor's claim first (its Ask bar at the caret, its bold), then to the
 * page's (Ask agent on what is on screen). Nothing claimed: the key stays Renshi's (⌘J the terminal, ⌘B the sidebar).
 */
export class FrameEditorKeys {
  /** The focused editor's (one at a time), then the page's standing ones. */
  private editor: EditorKeyClaim | null = null
  private page: EditorKeyClaim[] = []
  private told = ''

  constructor(private host: { tell(keys: EditorKey[]): void; hasFocus(): boolean }) {}

  /** An editor took the focus: its claim, until the returned release (on blur). */
  focusEditor(claim: EditorKeyClaim): () => void {
    this.editor = claim
    this.update()
    return () => {
      if (this.editor !== claim) return
      this.editor = null
      this.update()
    }
  }

  /** The page's own claim, while the frame has the focus: the returned function ends it. */
  claimPage(claim: EditorKeyClaim): () => void {
    this.page.push(claim)
    this.update()
    return () => {
      this.page = this.page.filter((c) => c !== claim)
      this.update()
    }
  }

  /** The keys claimed now. */
  keys(): EditorKey[] {
    const claims = [...(this.editor ? [this.editor] : []), ...(this.host.hasFocus() ? this.page : [])]
    return (['bold', 'ask'] as const).filter((key) => claims.some((c) => c.keys.includes(key)))
  }

  /** Tells Renshi when the keys changed (the frame's focus too: call it on the window's focus and blur). */
  update() {
    const keys = this.keys()
    if (keys.join() === this.told) return
    this.told = keys.join()
    this.host.tell(keys)
  }

  /** A claimed key was pressed: true when a claim took it. */
  run(key: EditorKey): boolean {
    if (!this.keys().includes(key)) return false
    if (this.editor?.keys.includes(key) && this.editor.run(key)) return true
    return [...this.page].reverse().some((c) => c.keys.includes(key) && c.run(key))
  }

  /** ⌘J (Ctrl+J) the user pressed in the page, left by everything else: Ask agent's (never a key Renshi relayed down). */
  keydown(e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'defaultPrevented' | 'isComposing' | 'isTrusted' | 'preventDefault'>) {
    if (!e.isTrusted || e.defaultPrevented || e.isComposing || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'j') return
    if ((IS_MAC ? e.metaKey : e.ctrlKey) && this.run('ask')) e.preventDefault()
  }
}

let shared: FrameEditorKeys | undefined

/**
 * The frame's (the kit's editors and the page's screen share it), telling Renshi over the port and hearing the window on
 * first use. The keys Renshi sends down (`editorKey`) reach it through the page's link (`runtime/frame-link.ts`).
 */
export function frameEditorKeys(): FrameEditorKeys {
  if (shared) return shared
  // None in a test in Node (no DOM): the claims still hold, nothing is heard.
  const win = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : undefined
  const made = new FrameEditorKeys({
    tell: (keys) => kitPort().then((port) => port.tell('editorKeys', { keys })).catch(ignore),
    hasFocus: () => !!win && win.document.hasFocus()
  })
  win?.addEventListener('keydown', (e) => made.keydown(e))
  win?.addEventListener('focus', () => made.update())
  win?.addEventListener('blur', () => made.update())
  shared = made
  return made
}
