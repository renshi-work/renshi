import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { NodeSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { PopoverAnchor } from '@renshi/design/components/popover'
import { LinkCardPopover, openLink, useLinkCard } from '../../../features/links/renderer'
import { AppLinksContext } from '@/lib/app-links'
import { useLinkBrowsers } from '@/lib/link-browsers'
import { linkAddress } from './link-address'
import { LinkField } from './LinkField'
import { MEDIA_LINK, type ResolveSrc } from './media-view'
import { linkAt, linkFrom, setLinkApps } from './note-links'
import { webMedia, type WebMedia } from './web-media'

/** A web link of the page, as the pointer or the caret found it. */
interface PageLink {
  element: Element
  href: string
  words: string
  /** It names a file: a click opens it where files open. */
  file?: boolean
  /** Its place in the text, for Edit; absent when it has no words to edit. */
  range?: { from: number; to: number }
  /** All of it, what it holds besides words included. */
  whole: { from: number; to: number }
}

/** The web link drawn by `a`, or null for a link that leads nowhere. */
function pageLink(view: EditorView, a: Element, files: boolean): PageLink | null {
  // An image of the web: its address, under its description.
  const at = view.posAtDOM(a, 0)
  if (a.classList.contains(MEDIA_LINK)) return { element: a, whole: { from: at, to: at + 1 }, href: a.getAttribute('href') ?? '', words: a.querySelector('.note-link')?.textContent ?? '' }
  const link = linkFrom(view.state, at, files)
  return link && { element: a, whole: { from: link.from, to: link.to }, href: link.href, words: link.words, file: link.file, range: link.words ? { from: link.from, to: link.to } : undefined }
}

/** The link under the pointer; a player inside one keeps its own clicks. */
const anchorOf = (target: EventTarget | null) => (target instanceof Element && !(target instanceof HTMLMediaElement) ? target.closest('a') : null)

const SAVE = { image: 'Save image here', video: 'Save video here', audio: 'Save sound here' }

/** How far the pointer moves before a press is a drag. */
const DRAG_PX = 4

/** Some of the page is selected. */
function selecting(view: EditorView): boolean {
  const selection = document.getSelection()
  return !!selection && !selection.isCollapsed && view.dom.contains(selection.anchorNode)
}

/**
 * The page's web links behave as the chat's (ChatLink): a click opens one in the installed app that knows it,
 * else in the browser the user chose, Ctrl/⌘-click in the other one, and resting on it, a right-click or the context-menu key with the caret in it opens its card, which also
 * has Edit link (its address in the card's place: `LinkField`) and Remove link. A link to a file has a card too, with Open.
 */
export function NoteLinkCard({
  editor,
  editable,
  claimsClick,
  onOpenFile,
  imageSrc,
  onSaveMedia
}: {
  editor: Editor
  editable: boolean
  /** The page keeps this plain click on a link for itself (a comment's passage). */
  claimsClick?: (target: Element) => boolean
  /** A link to a file was clicked; left out, such links lead nowhere. */
  onOpenFile?: (href: string) => void
  /** The document's gate, which says what it shows as a link. */
  imageSrc?: ResolveSrc
  /** Saves media of the web that a link stands for beside the document. */
  onSaveMedia?: (web: WebMedia[]) => void
}) {
  const card = useLinkCard<PageLink>()
  /** The link whose address is being edited, in its card. */
  const [editing, setEditing] = useState<PageLink | null>(null)
  const { close, rest, leave, keepOpen, openMenu } = card
  const apps = useContext(AppLinksContext)
  const browsers = useLinkBrowsers()
  const callbacks = useRef({ claimsClick, onOpenFile, apps, browsers })
  useEffect(() => {
    callbacks.current = { claimsClick, onOpenFile, apps, browsers }
  })
  // Shown again after an <Activity> hid it, the editor is destroyed until the next render (`NoteEditor`).
  useEffect(() => {
    if (!editor.isDestroyed) setLinkApps(editor.view, apps)
  }, [editor, apps])

  useEffect(() => {
    if (editor.isDestroyed) return
    const view = editor.view
    const dom = view.dom
    let hovered: Element | null = null
    let shown: Element | null = null

    const onOver = (e: PointerEvent) => {
      const a = anchorOf(e.target)
      if (a === hovered) return
      if (hovered) leave()
      hovered = a
      if (!a || e.pointerType === 'touch' || e.buttons || selecting(view)) return
      const link = pageLink(view, a, !!callbacks.current.onOpenFile)
      if (!link) return
      // Back on the link whose card is open.
      if (a === shown) keepOpen()
      shown = a
      rest(link)
    }
    const onLeave = () => {
      if (hovered) leave()
      hovered = null
    }
    let pressed = { x: 0, y: 0 }
    const onDown = (e: PointerEvent) => {
      pressed = { x: e.clientX, y: e.clientY }
      // A press is about the page, not the card that was coming.
      close()
    }
    const onClick = (e: MouseEvent) => {
      const a = anchorOf(e.target)
      if (!a) return
      // The page opens links itself: in a read-only one the browser would follow them too.
      e.preventDefault()
      const link = pageLink(view, a, !!callbacks.current.onOpenFile)
      // `detail` is 0 for Enter on a focused link, 2 for the second click of a double click.
      const dragged = e.detail > 0 && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > DRAG_PX && selecting(view)
      if (!link || e.button !== 0 || e.detail > 1 || e.shiftKey || dragged) return
      // Chromium leaves a selected link selected when it is clicked: the toolbar would stay over it.
      if (link.range && selecting(view)) document.getSelection()?.collapseToEnd()
      if (link.file) return void (!callbacks.current.claimsClick?.(e.target as Element) && callbacks.current.onOpenFile?.(link.href))
      const modified = e.metaKey || e.ctrlKey
      if (!modified && callbacks.current.claimsClick?.(e.target as Element)) return
      openLink(link.href, { words: link.words.trim(), apps: callbacks.current.apps?.targets(link.href) ?? [], browsers: callbacks.current.browsers, modified })
    }
    const onAuxClick = (e: MouseEvent) => {
      if (anchorOf(e.target)) e.preventDefault()
    }
    const onContextMenu = (e: MouseEvent) => {
      const a = anchorOf(e.target)
      const link = a && pageLink(view, a, !!callbacks.current.onOpenFile)
      if (!link) return
      e.preventDefault()
      shown = a
      openMenu(link)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return
      // Read-only: a link reached with Tab. Editable: the caret's.
      const a = anchorOf(e.target) ?? selectedAnchor(view) ?? caretAnchor(view, !!callbacks.current.onOpenFile)
      const link = a && pageLink(view, a, !!callbacks.current.onOpenFile)
      if (!link) return
      e.preventDefault()
      openMenu(link)
    }
    const onTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged) close()
    }

    dom.addEventListener('pointerover', onOver)
    dom.addEventListener('pointerleave', onLeave)
    dom.addEventListener('pointerdown', onDown)
    dom.addEventListener('click', onClick)
    dom.addEventListener('auxclick', onAuxClick)
    dom.addEventListener('contextmenu', onContextMenu)
    dom.addEventListener('keydown', onKeyDown)
    editor.on('transaction', onTransaction)
    return () => {
      dom.removeEventListener('pointerover', onOver)
      dom.removeEventListener('pointerleave', onLeave)
      dom.removeEventListener('pointerdown', onDown)
      dom.removeEventListener('click', onClick)
      dom.removeEventListener('auxclick', onAuxClick)
      dom.removeEventListener('contextmenu', onContextMenu)
      dom.removeEventListener('keydown', onKeyDown)
      editor.off('transaction', onTransaction)
    }
  }, [editor, close, rest, leave, keepOpen, openMenu])

  const { link } = card
  // A new anchor for each link, so a card already open moves to it.
  const anchor = useMemo(() => {
    if (!link) return null
    let rect = link.element.getBoundingClientRect()
    return {
      current: {
        contextElement: editor.view.dom,
        // The page may redraw the link (a comment's highlight): the card stays where it was.
        getBoundingClientRect: () => (link.element.isConnected ? (rect = link.element.getBoundingClientRect()) : rect)
      }
    }
  }, [editor, link])
  if (!link || !anchor) return null

  const { range } = link
  const web = editable && onSaveMedia && imageSrc ? webMedia(editor.state.doc, imageSrc, link.whole) : []
  /** Another address for the link's words, "" to take the link off; the caret goes on after them. */
  const relink = (typed: string) => {
    if (!range) return
    const href = linkAddress(typed, { files: !!onOpenFile, ...(link.file && { was: 'file' }) })
    const chain = editor.chain().focus().setTextSelection(range)
    ;(href ? chain.setLink({ href }) : chain.unsetLink()).setTextSelection(range.to).run()
    card.close()
  }
  return (
    <LinkCardPopover
      card={card}
      href={link.href}
      words={link.words.trim()}
      apps={apps?.targets(link.href) ?? []}
      browsers={browsers}
      onOpenFile={link.file && onOpenFile ? () => onOpenFile(link.href) : undefined}
      onEdit={
        editable && range
          ? () => {
              setEditing(link)
              // It stays while the pointer is elsewhere.
              openMenu(link)
            }
          : undefined
      }
      onRemove={editable && range ? () => relink('') : undefined}
      onSave={web.length ? () => onSaveMedia?.(web) : undefined}
      saveLabel={web.length ? SAVE[web[0].kind] : undefined}
      field={editing === link && range ? <LinkField address={link.href} onApply={relink} onRemove={() => relink('')} /> : undefined}
      onEscaped={() => {
        if (editor.isEditable) editor.view.focus()
        else if (link.element instanceof HTMLElement) link.element.focus()
      }}
    >
      <PopoverAnchor virtualRef={anchor} className="hidden" />
    </LinkCardPopover>
  )
}

/** The link of a selected web image. */
function selectedAnchor(view: EditorView): Element | null {
  const { selection } = view.state
  const node = selection instanceof NodeSelection ? view.nodeDOM(selection.from) : null
  return node instanceof Element ? node.querySelector(`.${MEDIA_LINK}`) : null
}

/** The element of the link holding the caret, its edges included. */
function caretAnchor(view: EditorView, files: boolean): Element | null {
  const link = linkAt(view.state, view.state.selection.head, files)
  if (!link) return null
  // Beside an image the place is in its parent: the node before it is the image.
  const at = view.domAtPos(link.from + 1)
  const node = (at.node instanceof Element && at.node.childNodes[at.offset - 1]) || at.node
  return (node instanceof Element ? node : node.parentElement)?.closest('a') ?? null
}
