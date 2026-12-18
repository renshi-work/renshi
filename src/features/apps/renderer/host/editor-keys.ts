import type { AppCommand } from '../../../../shared/core/commands'
import type { EditorKey } from '../../../../shared/core/editor-keys'
import type { FrameDown } from '../../shared/frame'
import { systemClient } from '@/lib/clients'

/** The frame that claims keys (its `AppFrameHost`): what Renshi sends it down. */
export interface KeyClaimer {
  post(message: FrameDown): void
}

/** Where the claim is told (main hides the menu items: `system.setEditorKeys`) and whether the focus is in a frame. */
export interface EditorKeysHost {
  tell(keys: EditorKey[]): void
  /** The focus is in a frame of Renshi's window (an app's page): a claim from elsewhere is refused. */
  focusInFrame(): boolean
}

/** The command of each claimable key (shortcuts.ts `editorKey`). */
const KEY_OF: Partial<Record<AppCommand['type'], EditorKey>> = { 'toggle-sidebar': 'bold', 'toggle-terminal': 'ask' }

/**
 * The menu keys an app page claims while it has the focus (SDK 1.6, op `editorKeys`): a mail editor's ⌘B, an editor's or
 * a screen's ⌘J. One frame at a time, the last to claim; its claim goes once the focus leaves the frames, the frame
 * says `[]`, or it closes. Main hides the menu items claimed, so the keys reach the page itself; a command that came
 * anyway (`route`) goes down as `editorKey`.
 */
export class EditorKeys {
  private claimant: { frame: KeyClaimer; keys: EditorKey[] } | null = null

  constructor(private host: EditorKeysHost) {}

  /** The frame's claim (`[]`: none). */
  claim(frame: KeyClaimer, keys: EditorKey[]) {
    if (keys.length && this.host.focusInFrame()) this.set({ frame, keys })
    else if (this.claimant?.frame === frame) this.set(null)
  }

  /** The frame is gone, or the focus left the frames: no claim stays behind. */
  release(frame?: KeyClaimer) {
    if (this.claimant && (!frame || this.claimant.frame === frame)) this.set(null)
  }

  /** A menu command whose key the focused page claims goes down to it: true when it did. */
  route(command: AppCommand): boolean {
    const key = KEY_OF[command.type]
    if (!key || !this.claimant?.keys.includes(key)) return false
    this.claimant.frame.post({ type: 'editorKey', key })
    return true
  }

  keys(): EditorKey[] {
    return this.claimant?.keys ?? []
  }

  private set(next: { frame: KeyClaimer; keys: EditorKey[] } | null) {
    const before = this.keys().join()
    this.claimant = next
    if (this.keys().join() !== before) this.host.tell(this.keys())
  }
}

let shared: EditorKeys | undefined

/** The window's: main told through `system.setEditorKeys`; a focus that lands outside the frames ends the claim. */
export function windowEditorKeys(): EditorKeys {
  if (shared) return shared
  const made = new EditorKeys({
    tell: (keys) => systemClient.setEditorKeys(keys),
    focusInFrame: () => document.hasFocus() && document.activeElement instanceof HTMLIFrameElement
  })
  document.addEventListener('focusin', (e) => !(e.target instanceof HTMLIFrameElement) && made.release())
  shared = made
  return made
}

/** Menu: the command goes down to the app page that claims its key (`dispatch`), true when it did. */
export const appEditorKey = (command: AppCommand): boolean => !!shared && shared.route(command)

/** The frame closed: its claim goes with it. */
export const releaseEditorKeys = (frame: KeyClaimer) => shared?.release(frame)
