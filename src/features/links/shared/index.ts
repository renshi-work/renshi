import { defineContract } from '../../../shared/ipc-contract'
import type { OpenInApp } from '../../open-in/shared'

/** What the renderer asks of main about links in the chat: `window.api.links`. */
export interface LinksCalls {
  /** The installed web browsers (kind `browser`, short names): a link card's "Open in ▸". */
  browsers(): Promise<OpenInApp[]>
  /** The default web browser's short name ("Chrome"), asked of the OS each time; null when it does not say. */
  defaultBrowser(): Promise<string | null>
  /** Opens a web link in the installed browser `appId` (a `browsers()` id). */
  openIn(url: string, appId: string): Promise<void>
  /** The icon of the site `url` is on, as a data URL (cached per origin); null when it has none or does not answer. */
  favicon(url: string): Promise<string | null>
}

export const linksContract = defineContract<LinksCalls>('links', {
  calls: { browsers: 'invoke', defaultBrowser: 'invoke', openIn: 'invoke', favicon: 'invoke' }
})
