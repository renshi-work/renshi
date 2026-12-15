import { Link } from '@tiptap/extension-link'

/** An address whose spaces in a row survive a table cell and an HTML attribute, which are both written with one. Those around it are no part of it. */
export const keepSpaces = (href: string) =>
  href
    .replace(/^\s+|\s+$/g, '')
    .split('/')
    .map((name) => (/ {2}/.test(name) ? (decodes(name) ? name : name.replaceAll('%', '%25')).replace(/ {2,}/g, (run) => '%20'.repeat(run.length)) : name))
    .join('/')

/** False for a name whose `%` is only a character (`100% done.png`): with a `%20` beside it, it must be written `%25`. */
function decodes(name: string) {
  try {
    decodeURIComponent(name)
    return true
  } catch {
    return false
  }
}

/** An address as markdown writes it: between `<>` when a space or a parenthesis would end it early. */
export const markdownAddress = (href: string) => {
  const line = keepSpaces(href.replace(/[\n\r]+/g, ''))
  return /[\s()<>]/.test(line) ? `<${line.replace(/[<>]/g, encodeURIComponent)}>` : line
}

/** Text on one line, for what a markdown line break would cut in two. */
export const oneLine = (text: string) => text.replace(/\s*[\n\r]\s*/g, ' ')

/** What follows the address: ` "title"`, or nothing. */
export const markdownTitle = (title: string | null | undefined) => (title ? ` "${oneLine(title).replace(/(["\\])/g, '\\$1')}"` : '')

/**
 * StarterKit's link, saved whole: TipTap puts the mark of `[![a](b.png)](url)` on text only, so the link around an image
 * was lost, and writes an address with a space or a parenthesis as it is, which is no link any more.
 */
export const MarkdownLink = Link.extend({
  parseMarkdown: (token, helpers) => {
    const mark = { type: 'link', attrs: { href: token.href as string, title: (token.title as string | undefined) || null } }
    return helpers.parseInline(token.tokens ?? []).map((node) => ({ ...node, marks: [...(node.marks ?? []), mark] }))
  },
  renderMarkdown: (node, helpers) => `[${helpers.renderChildren(node)}](${markdownAddress((node.attrs?.href as string | null) ?? '')}${markdownTitle(node.attrs?.title as string | null)})`
})
