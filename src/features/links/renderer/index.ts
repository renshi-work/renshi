/** The Links feature in the renderer: what the rest of the renderer may use (see ../CLAUDE.md). */
export { ChatLink } from './ChatLink'
export { linkify, type LinkifiedSegment } from './links'
export { FALLBACK_ICON, knownFavicon, loadFavicon, originOf } from './favicons'
export { linksClient } from './client'
export { useDefaultBrowser } from './use-web-browsers'
