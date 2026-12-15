/** The Links feature in the renderer: what the rest of the renderer may use (see ../CLAUDE.md). */
export { ChatLink } from './ChatLink'
export { LinkCardPopover, openLink, useLinkCard } from './LinkCard'
export { appLogoMarkup, linkAppIcon, linkIcon, releaseLinkIcon } from './link-icon'
export type { LinkAuthor } from './favicon-rule'
export { linkify, originOf, type LinkifiedSegment } from './links'
export { knownFavicon, loadFavicon } from './favicons'
export { linksClient } from './client'
export { useDefaultBrowser } from './use-web-browsers'
