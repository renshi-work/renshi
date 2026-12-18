import { Node, type Editor, type NodeViewRenderer } from '@tiptap/react'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PmNode } from '@tiptap/pm/model'
import { Plugin, type EditorState, type Transaction } from '@tiptap/pm/state'
import { cleanStyle, openingTag, tagAttributes, TOKEN } from './html-tree'
import { ADDING_SRC, EMPTY_SRC, LOADING_SRC, whenMediaFound, type ResolveSrc } from './media-view'

/*
 * A mail editor's signature (SDK 1.6 `RichTextSignatures`, `docs/architecture/mail-signatures-plan.md`): one block at the
 * end of the text, `<div data-renshi-signature="id" data-renshi-signature-name="name">inner</div>`, its inside exactly
 * as given. Never edited in place: an atom, shown inert on white as it will be sent, chosen from the owner's menu.
 */

export const SIGNATURE_ATTRIBUTE = 'data-renshi-signature'
export const SIGNATURE_NAME_ATTRIBUTE = 'data-renshi-signature-name'
/** The inside, carried in an attribute while the editor holds it (`signatureMarked`), written back by `writtenSignature`. */
const INNER_ATTRIBUTE = 'data-renshi-signature-html'

export interface SignatureBlockAttrs {
  id: string
  name: string
  html: string
}

/** One signature an owner offers (`RichTextSignatureChoice`). */
export interface NoteSignatureChoice {
  id: string
  name: string
  default?: boolean
}

/** What an owner gives a mail editor's signature (`RichTextSignatures`): its choices, a block's inside, where to edit. */
export interface NoteSignatures {
  choices: () => NoteSignatureChoice[]
  block: (id: string) => Promise<string | null>
  edit?: () => void
  /** A change that could not be made, in words (a signature gone). */
  onError?: (words: string) => void
}

/** Mail's `escapeHtml`, so the block is written as Mail writes it (`signatureBlockHtml`). */
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** The block as the owner reads and writes it. */
export const signatureBlockHtml = ({ id, name, html }: SignatureBlockAttrs) => `<div ${SIGNATURE_ATTRIBUTE}="${escapeHtml(id)}" ${SIGNATURE_NAME_ATTRIBUTE}="${escapeHtml(name)}">${html}</div>`

/**
 * Where the last signature block of `html` is, by its tags (`<div>`s counted, never a pattern replaced in place): from
 * its opening tag to the end of its closing one, its inside between. Undefined when there is none.
 */
export function findSignatureBlock(html: string): { start: number; end: number; inner: [number, number]; id: string; name: string } | undefined {
  let found: ReturnType<typeof findSignatureBlock>
  let open: { start: number; innerStart: number; id: string; name: string; depth: number } | undefined
  let depth = 0
  TOKEN.lastIndex = 0
  for (let match = TOKEN.exec(html); match; match = TOKEN.exec(html)) {
    const [token, closing, opening, attrs] = match
    if (opening?.toLowerCase() === 'div') {
      depth++
      const read = tagAttributes(attrs)
      if (!open && read.has(SIGNATURE_ATTRIBUTE)) open = { start: match.index, innerStart: TOKEN.lastIndex, id: read.get(SIGNATURE_ATTRIBUTE) ?? '', name: read.get(SIGNATURE_NAME_ATTRIBUTE) ?? '', depth }
    } else if (closing?.toLowerCase() === 'div') {
      if (open && depth === open.depth) {
        found = { start: open.start, end: TOKEN.lastIndex, inner: [open.innerStart, match.index], id: open.id, name: open.name }
        open = undefined
      }
      depth = Math.max(0, depth - 1)
    } else if (opening && /^(script|style|textarea|title)$/i.test(opening)) {
      // Their text is no HTML.
      const end = new RegExp(`</${opening}\\s*>`, 'ig')
      end.lastIndex = TOKEN.lastIndex
      TOKEN.lastIndex = end.exec(html) ? end.lastIndex : html.length
    }
    void token
  }
  // A block never closed runs to the end.
  if (open) found = { start: open.start, end: html.length, inner: [open.innerStart, html.length], id: open.id, name: open.name }
  return found
}

/**
 * `value` as the editor reads it: its signature block's inside carried in an attribute, so the editor gives it back
 * exactly (a DOM would write it its own way). Other text is left as it is.
 */
export function signatureMarked(html: string): string {
  const block = findSignatureBlock(html)
  if (!block) return html
  const inner = html.slice(...block.inner)
  const tag = openingTag('div', [
    [SIGNATURE_ATTRIBUTE, block.id],
    [SIGNATURE_NAME_ATTRIBUTE, block.name],
    [INNER_ATTRIBUTE, inner]
  ])
  return `${html.slice(0, block.start)}${tag}</div>${html.slice(block.end)}`
}

const EMPTY_DIV = /<div\b((?:"[^"]*"|'[^']*'|[^'">])*)>\s*<\/div\s*>/gi

/** The editor's HTML as the owner saves it: the signature block written back with its inside as it was given. */
export function writtenSignature(html: string): string {
  if (!html.includes(INNER_ATTRIBUTE)) return html
  return html.replace(EMPTY_DIV, (tag, attrs: string) => {
    const read = tagAttributes(attrs)
    if (!read.has(INNER_ATTRIBUTE) || !read.has(SIGNATURE_ATTRIBUTE)) return tag
    return signatureBlockHtml({ id: read.get(SIGNATURE_ATTRIBUTE)!, name: read.get(SIGNATURE_NAME_ATTRIBUTE) ?? '', html: read.get(INNER_ATTRIBUTE)! })
  })
}

// ---- the document -----------------------------------------------------------------------------------

/** The signature blocks of a document, in order. */
function blocksOf(doc: PmNode): { pos: number; node: PmNode }[] {
  const found: { pos: number; node: PmNode }[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'signatureBlock') found.push({ pos, node })
    return !node.isTextblock
  })
  return found
}

/** The signature the text ends with, or null. */
export function currentSignature(state: Pick<EditorState, 'doc'>): SignatureBlockAttrs | null {
  const last = blocksOf(state.doc).at(-1)
  return last ? (last.node.attrs as SignatureBlockAttrs) : null
}

/**
 * The block made `block` (null takes it out), at the text's end when there is none, as one step of undo. Null when
 * nothing changes.
 */
export function setSignatureTr(state: EditorState, block: SignatureBlockAttrs | null): Transaction | null {
  const type = state.schema.nodes.signatureBlock
  if (!type) return null
  const tr = closeHistory(state.tr)
  const found = blocksOf(state.doc)
  const last = found.at(-1)
  if (!block) {
    for (const { pos, node } of found.reverse()) tr.delete(pos, pos + node.nodeSize)
    return tr.docChanged ? tr : null
  }
  const node = type.create(block)
  if (last && last.node.attrs.id === block.id && last.node.attrs.html === block.html && last.node.attrs.name === block.name) return null
  if (last) tr.replaceWith(last.pos, last.pos + last.node.nodeSize, node)
  else {
    // After a last empty line nothing is written: the block goes in its place.
    const end = state.doc.lastChild
    const emptyLast = end?.type.name === 'paragraph' && !end.content.size && state.doc.childCount > 1
    if (emptyLast) tr.replaceWith(state.doc.content.size - end.nodeSize, state.doc.content.size, node)
    else tr.insert(state.doc.content.size, node)
  }
  return tr
}

/**
 * The text kept as it must be: one block, last, with a line before it to write in. A paste or a move that breaks it is
 * mended in the same step.
 */
export function signatureFixTr(state: EditorState): Transaction | null {
  const found = blocksOf(state.doc)
  if (!found.length) return null
  const tr = state.tr
  const keep = found[found.length - 1]
  const lastChild = state.doc.lastChild
  const isLast = keep.pos + keep.node.nodeSize === state.doc.content.size && lastChild === keep.node
  if (found.length === 1 && isLast && state.doc.childCount > 1) return null
  for (const { pos, node } of [...found].reverse()) tr.delete(tr.mapping.map(pos), tr.mapping.map(pos + node.nodeSize))
  tr.insert(tr.doc.content.size, keep.node)
  if (tr.doc.childCount === 1) tr.insert(0, state.schema.nodes.paragraph.create())
  return tr.doc.eq(state.doc) ? null : tr
}

// ---- how it shows -----------------------------------------------------------------------------------

/** What never shows in the block: what runs, loads, styles the page or takes input. */
const DROPPED = 'script,style,link,meta,base,head,title,iframe,frame,frameset,object,embed,applet,form,input,button,select,textarea,option,noscript,template,svg,math,video,audio,source,picture,canvas'
const LINK = /^\s*(?:https?|mailto|tel):/i

/**
 * The shadow root's rules: white as an email shows, its own text, nothing of the page's. Never edited, it shows no text
 * selection: a selection around it (the block selected, the editor then left) would grey it all, its outline says it.
 */
const BLOCK_CSS = `
:host { display: block; background: #ffffff; color: #1f2933; color-scheme: light; padding: 10px 12px; border-radius: 6px; font: 14px/1.4 system-ui, sans-serif; overflow-wrap: anywhere; }
::selection { background: transparent; }
img { max-width: 100%; }
img[data-empty], img[data-loading] { display: inline-block; min-width: 24px; min-height: 24px; outline: 1px dashed #b8c0c8; outline-offset: -1px; }
a { cursor: default; }
`

/**
 * The block's inside, parsed inert (nothing loads or runs while it is read) and made safe: no script, style sheet,
 * frame, form or player, no `on*` handler, links only to http(s), mailto and tel, styles reduced to the signature's,
 * pictures only from `resolveSrc` (none it refuses; a frame for one it is finding, `waiting` told).
 */
export function inertSignature(html: string, resolveSrc: ResolveSrc | undefined, waiting: () => void): DocumentFragment {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  for (const element of doc.body.querySelectorAll(DROPPED)) element.remove()
  for (const element of doc.body.querySelectorAll('*')) {
    for (const { name, value } of [...element.attributes]) {
      const lower = name.toLowerCase()
      if (lower === 'style') {
        const style = cleanStyle(value)
        if (style) element.setAttribute('style', style)
        else element.removeAttribute(name)
      } else if (lower === 'href') {
        if (!LINK.test(value)) element.removeAttribute(name)
      } else if (lower.startsWith('on') || /^(?:src|srcset|background|action|formaction|ping|target|xlink:href|lowsrc|dynsrc|poster|data|code|codebase)$/.test(lower)) {
        // An image's `src` is set below, from the gate.
        if (!(lower === 'src' && element.localName === 'img')) element.removeAttribute(name)
      }
    }
    if (element.localName !== 'img') continue
    const src = element.getAttribute('src')?.trim() ?? ''
    element.removeAttribute('src')
    const shown = src && resolveSrc ? resolveSrc(src) : ''
    if (shown === LOADING_SRC || shown === ADDING_SRC) {
      element.setAttribute('data-loading', '')
      waiting()
    } else if (!shown || shown === EMPTY_SRC || shown.startsWith('about:')) element.setAttribute('data-empty', '')
    else element.setAttribute('src', shown)
  }
  const fragment = document.createDocumentFragment()
  fragment.append(...[...doc.body.childNodes].map((node) => document.adoptNode(node)))
  return fragment
}

/** The class of the slot the name button is drawn in (`NoteSignatureButton`), at the block's top corner. */
export const SIGNATURE_SLOT = 'note-signature-slot'

const signatureView =
  (resolveSrc: ResolveSrc | undefined): NodeViewRenderer =>
  ({ node: first, editor }) => {
    let node: PmNode = first
    const dom = document.createElement('div')
    dom.className = 'note-signature-block'
    dom.contentEditable = 'false'
    const host = document.createElement('div')
    const slot = document.createElement('div')
    slot.className = SIGNATURE_SLOT
    dom.append(host, slot)
    const root = host.attachShadow({ mode: 'open' })
    // Its links lead nowhere from here: the frame would follow them.
    root.addEventListener('click', (e) => e.preventDefault(), true)
    let stop: (() => void) | undefined
    const draw = () => {
      stop?.()
      stop = undefined
      const style = document.createElement('style')
      style.textContent = BLOCK_CSS
      const inner = inertSignature((node.attrs.html as string) ?? '', resolveSrc, () => (stop ??= whenMediaFound(editor as Editor, draw)))
      root.replaceChildren(style, inner)
      dom.setAttribute('aria-label', `Signature: ${(node.attrs.name as string) || 'untitled'}`)
    }
    draw()
    return {
      dom,
      update: (next) => {
        if (next.type !== node.type) return false
        const changed = next.attrs.html !== node.attrs.html || next.attrs.name !== node.attrs.name
        node = next
        if (changed) draw()
        return true
      },
      // The name button's presses are its own.
      stopEvent: (e) => !!(e.target instanceof Element && e.target.closest(`.${SIGNATURE_SLOT}`)),
      ignoreMutation: () => true,
      destroy: () => stop?.()
    }
  }

export interface SignatureBlockOptions {
  /** The editor's gate (`imageSrc`): the block's pictures load only from what it gives. */
  resolveSrc?: ResolveSrc
}

/** The block itself: parsed from `div[data-renshi-signature]`, an atom, kept last. */
export const SignatureBlock = Node.create<SignatureBlockOptions>({
  name: 'signatureBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  isolating: true,

  addOptions() {
    return { resolveSrc: undefined }
  },

  addAttributes() {
    // Read by the rule below, never from an attribute of the same name.
    const attribute = { default: '', rendered: false, parseHTML: () => null }
    return { id: attribute, name: attribute, html: attribute }
  },

  parseHTML() {
    return [
      {
        tag: `div[${SIGNATURE_ATTRIBUTE}]`,
        priority: 1100,
        getAttrs: (element: HTMLElement) => ({
          id: element.getAttribute(SIGNATURE_ATTRIBUTE) ?? '',
          name: element.getAttribute(SIGNATURE_NAME_ATTRIBUTE) ?? '',
          html: element.getAttribute(INNER_ATTRIBUTE) ?? element.innerHTML
        })
      }
    ]
  },

  renderHTML({ node }) {
    return ['div', { [SIGNATURE_ATTRIBUTE]: node.attrs.id, [SIGNATURE_NAME_ATTRIBUTE]: node.attrs.name, [INNER_ATTRIBUTE]: node.attrs.html }]
  },

  addNodeView() {
    return signatureView(this.options.resolveSrc)
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction: (transactions, _old, state) => (transactions.some((tr) => tr.docChanged) ? signatureFixTr(state) : null)
      })
    ]
  }
})

/**
 * Makes the text's signature `id` (asked of the owner's `block`) or none (null), as one step of undo. Rejects in words
 * when the owner no longer has it.
 */
export async function setSignature(editor: Editor, signatures: NoteSignatures | undefined, id: string | null): Promise<void> {
  let block: SignatureBlockAttrs | null = null
  if (id !== null) {
    if (!signatures) throw new Error('This editor has no signatures.')
    const html = await signatures.block(id)
    if (html === null) throw new Error('This signature is no longer there.')
    block = { id, name: signatures.choices().find((c) => c.id === id)?.name ?? currentSignature(editor.state)?.name ?? '', html }
  }
  if (editor.isDestroyed || !editor.isEditable) return
  const tr = setSignatureTr(editor.state, block)
  if (!tr) return
  editor.view.dispatch(tr)
  // What is typed next is a step of its own.
  editor.view.dispatch(closeHistory(editor.state.tr))
}
