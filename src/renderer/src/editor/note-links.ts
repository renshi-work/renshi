import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { FileTextIcon } from 'lucide-react'
import { Extension } from '@tiptap/react'
import type { Mark, Node as PmNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { appLogoMarkup, linkAppIcon, linkIcon, originOf, releaseLinkIcon, type LinkAuthor } from '../../../features/links/renderer'
import type { AppLinks, AppLinkTarget } from '@/lib/app-links'
import { isFileLink } from '@/lib/file-links'
import { isWebUrl } from '../../../shared/core/links'

/*
 * The web links of a document, and its links to files where its owner opens them, read as links: the link colour and
 * the site's icon in front (the logo of the installed app that opens it, if one does; a page for a file), as in the chat.
 * Decorations only, so the document and what is saved stay as written. Their clicks and card: NoteLinkCard.
 */

/** One link a click opens: everything side by side under the same link mark (bold words inside it, an image). */
export interface WebLink {
  from: number
  to: number
  href: string
  /** Its text; empty for a link that only holds an image. */
  words: string
  /** Where its text starts, for the icon; null without text. */
  textFrom: number | null
  mark: Mark
  /** It names a file (`isFileLink`), not a page of the web. */
  file?: true
}

/** The document's http(s) links, in order, with `files` those to files too. Any other link (an anchor, a mail address) leads nowhere. */
export function webLinks(doc: PmNode, files = false): WebLink[] {
  const links: WebLink[] = []
  doc.descendants((block, blockPos) => {
    if (!block.isTextblock) return true
    let current: WebLink | null = null
    block.forEach((child, offset) => {
      const from = blockPos + 1 + offset
      const mark = child.marks.find((m) => m.type.name === 'link')
      const href = mark?.attrs.href as string | undefined
      const file = files && isFileLink(href)
      if (!mark || !(file || isWebUrl(href))) {
        current = null
        return
      }
      if (!current?.mark.eq(mark)) {
        current = { from, to: from, href, words: '', textFrom: null, mark, ...(file && { file: true as const }) }
        links.push(current)
      }
      current.to = from + child.nodeSize
      if (child.isText) {
        current.textFrom ??= from
        current.words += child.text ?? ''
      }
    })
    return false
  })
  return links
}

/** The web link at `pos`, both its edges included; between two links, the one that starts there. */
export function linkAt(state: Pick<EditorState, 'doc'>, pos: number, files = false): WebLink | null {
  return webLinks(state.doc, files).findLast((l) => l.from <= pos && pos <= l.to) ?? null
}

/** The web link of the element that starts at `pos`: not one that ends there, beside a link that leads nowhere. */
export function linkFrom(state: Pick<EditorState, 'doc'>, pos: number, files = false): WebLink | null {
  return webLinks(state.doc, files).find((l) => l.from <= pos && pos < l.to) ?? null
}

/** With `note-link-mark`'s padding, keeps the icon on the line of the link's first characters. */
const WORD_JOINER = '⁠'

/** A page's icon for a link to a file (Lucide's file-text), as plain DOM. */
function fileIcon(): HTMLElement {
  const icon = document.createElement('span')
  icon.className = 'note-link-icon'
  icon.innerHTML = renderToStaticMarkup(createElement(FileTextIcon))
  return icon
}

function iconWidget({ href, file }: WebLink, author: LinkAuthor, app: AppLinkTarget | undefined): HTMLElement {
  const element = document.createElement('span')
  element.className = 'note-link-mark'
  element.contentEditable = 'false'
  element.setAttribute('aria-hidden', 'true')
  element.append(file ? fileIcon() : app ? linkAppIcon(app, 'note-link-icon') : linkIcon(href, author, 'note-link-icon'), WORD_JOINER)
  return element
}

export function linkDecorations(doc: PmNode, author: LinkAuthor, apps: AppLinks | null = null, files = false): DecorationSet {
  return DecorationSet.create(
    doc,
    webLinks(doc, files).flatMap((link) => {
      const look = Decoration.inline(link.from, link.to, { class: 'note-link' })
      if (link.textFrom === null) return [look]
      const app = link.file ? undefined : apps?.targets(link.href)[0]
      const icon = Decoration.widget(link.textFrom, () => iconWidget(link, author, app), {
        side: -1,
        // Inside the link's own element: it is clicked and hovered as part of it.
        marks: [link.mark],
        // Keyed by the app's logo (an update may change it), else the site: the same icon element stays while the rest of the link is typed.
        key: `note-link-icon:${link.file ? 'file' : app ? appLogoMarkup(app) : originOf(link.href)}`,
        ignoreSelection: true,
        destroy: (node) => node.firstChild && releaseLinkIcon(node.firstChild)
      })
      return [icon, look]
    })
  )
}

interface NoteLinksState {
  set: DecorationSet
  apps: AppLinks | null
}

const noteLinksKey = new PluginKey<NoteLinksState>('noteLinks')

/** The installed apps that open links changed: the icons follow. Nothing of the document changes. */
export function setLinkApps(view: EditorView, apps: AppLinks | null) {
  if (noteLinksKey.getState(view.state)?.apps !== apps) view.dispatch(view.state.tr.setMeta(noteLinksKey, { apps }).setMeta('addToHistory', false))
}

/** `author`: who wrote the document's links, which decides whose site may be asked for its icon (features/links). `files`: links to files are opened too. */
export const NoteLinks = Extension.create<{ author: LinkAuthor; files: boolean }>({
  name: 'noteLinks',

  addOptions() {
    return { author: 'agent', files: false }
  },

  addProseMirrorPlugins() {
    const { author, files } = this.options
    return [
      new Plugin<NoteLinksState>({
        key: noteLinksKey,
        state: {
          init: (_, { doc }) => ({ set: linkDecorations(doc, author, null, files), apps: null }),
          apply: (tr, state) => {
            const changed = tr.getMeta(noteLinksKey) as Pick<NoteLinksState, 'apps'> | undefined
            if (!changed && !tr.docChanged) return state
            const apps = changed ? changed.apps : state.apps
            return { set: linkDecorations(tr.doc, author, apps, files), apps }
          }
        },
        props: { decorations: (state) => noteLinksKey.getState(state)?.set }
      })
    ]
  }
})
