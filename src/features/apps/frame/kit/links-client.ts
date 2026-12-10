import type { LinksCalls } from '../../../links/shared'
import { kitPort } from './kit-port'

/**
 * The Links feature's `linksClient` in the app's frame (main/frame-bundle.ts swaps it in for the window's
 * `window.api.links`): a web link's card in the kit's MarkdownContent asks Renshi over the port.
 */
export const linksClient: LinksCalls = {
  browsers: async () => (await kitPort()).ask('browsers', {}) as ReturnType<LinksCalls['browsers']>,
  defaultBrowser: async () => (await kitPort()).ask('defaultBrowser', {}) as ReturnType<LinksCalls['defaultBrowser']>,
  openIn: async (url, app) => (await kitPort()).tell('openIn', { url, app }),
  favicon: async (url) => (await kitPort()).ask('favicon', { url }) as ReturnType<LinksCalls['favicon']>
}
