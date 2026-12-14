import type { Options } from 'react-markdown'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'

/**
 * Raw HTML in Markdown, rendered the way GitHub does: parsed (`rehype-raw`), then cut down to a safe subset
 * (`rehype-sanitize`'s default schema: no scripts, event handlers, `style`, iframes or comments; `align` kept).
 * For files the user opens (`MarkdownContent`'s `html`), never an agent's answer.
 */
export const RAW_HTML_PLUGINS: NonNullable<Options['rehypePlugins']> = [rehypeRaw, [rehypeSanitize, defaultSchema]]
