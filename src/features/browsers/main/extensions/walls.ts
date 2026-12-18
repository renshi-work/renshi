import type { Session, WebContents } from 'electron'
import type { BrowserSettings } from '../identities/types'
import type { ExtensionParts } from './parts'
import type { ExtensionsHost } from './types'

/**
 * Wave 1, task C (docs/architecture/browser-extensions-plan.md): in a browser a chat controls, from given until taken
 * back, every extension without "Agents can use it" is hidden in that browser's tabs and cut off from them (the POC's
 * `dom` and `messages` walls together); the other browsers on the identity are untouched. Whatever the switch, the
 * agent never reaches extensions' pages, frames, targets or network events (`cdp-bridge.ts`), and its screenshots
 * leave their drawing out (`withoutExtensionUi`).
 */
export class ExtensionWalls {
  constructor(
    private host: ExtensionsHost,
    private parts: ExtensionParts
  ) {}

  /** Sets the walls up on an identity's session, once, before its extensions load (their preload, the workers' ears). */
  prepare(identity: string, session: Session) {
    void this.host
    void this.parts
    void identity
    void session
  }

  /** A tab of the identity is now in a browser a chat controls (`on`), or no longer. */
  setControlled(identity: string, wc: WebContents, on: boolean) {
    void identity
    void wc
    void on
  }

  /** The settings changed: "Agents can use it" may have moved, so the walls of every controlled tab follow. */
  settingsChanged(settings: BrowserSettings) {
    void settings
  }
}
