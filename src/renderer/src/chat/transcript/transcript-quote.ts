/**
 * Replies on a passage of the chat (`TranscriptQuote`), DOM side: what a selection in the transcript quotes, where a
 * quote is in an item again, and painting a passage with the CSS Custom Highlight API (::highlight(renshi-quote) in
 * globals.css, the technique of `useDomFind`), which keeps it visible once the selection is gone.
 *
 * Every item that can be quoted carries `data-transcript-item` (its id), `data-transcript-source` (agent / user /
 * tool) and, for a tool, `data-tool` (its name). Pills, buttons and other controls are never part of a quote.
 */
import { createContext } from 'react'
import type { QuoteSource } from '../../../../features/quotes/shared'

/** What is never part of a quote: pills, buttons (a row's line, a code block's copy button) and anything marked so. */
const SKIP = '[data-quote-skip], button, [role="button"]'
const ITEM = '[data-transcript-item]'

export const QUOTE_HIGHLIGHT = 'renshi-quote'

export interface TranscriptSelection {
  /** A copy of the selected range (the selection itself goes when the comment field takes the focus). */
  range: Range
  /** The selected words, controls left out. */
  text: string
  /** The item the selection starts in. */
  itemId: string
  source: QuoteSource
  /** With `source` 'tool': the tool's name. */
  tool?: string
  /** Selected upward: the caret (the selection's focus) is at its start. */
  backward: boolean
}

const elementOf = (node: Node): Element | null => (node instanceof Element ? node : node.parentElement)

/** The item a node is in. */
function itemOf(node: Node): HTMLElement | null {
  return elementOf(node)?.closest<HTMLElement>(ITEM) ?? null
}

/**
 * The words of a range as they read (line breaks between blocks, unlike `Range.toString`), controls left out: a copy
 * of the range laid out off screen, read with `innerText`.
 */
export function rangeText(range: Range): string {
  const base = elementOf(range.commonAncestorContainer)
  const holder = document.createElement('div')
  holder.setAttribute('aria-hidden', 'true')
  holder.style.cssText = `position:fixed;left:-100000px;top:0;width:800px;pointer-events:none;white-space:${base ? getComputedStyle(base).whiteSpace : 'normal'}`
  holder.append(range.cloneContents())
  for (const el of holder.querySelectorAll(SKIP)) el.remove()
  // Off screen, `content-visibility: auto` (the scroller's items) would skip what innerText reads.
  for (const el of holder.querySelectorAll<HTMLElement>('*')) el.style.contentVisibility = 'visible'
  document.body.append(holder)
  const text = holder.innerText
  holder.remove()
  return text
}

/** The document's selection when it quotes something of the transcript in `container`; else null. */
export function transcriptSelection(container: HTMLElement): TranscriptSelection | null {
  const selection = document.getSelection()
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null
  const range = selection.getRangeAt(0)
  if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) return null
  const start = itemOf(range.startContainer)
  if (!start) return null
  const text = rangeText(range)
  if (!text.trim()) return null
  const end = itemOf(range.endContainer)
  const kind = (el: HTMLElement) => el.dataset.transcriptSource as QuoteSource
  const mixed = !end || (end !== start && !start.contains(end) && !end.contains(start) && (kind(end) !== kind(start) || kind(start) === 'tool'))
  const source: QuoteSource = mixed ? 'mixed' : kind(start)
  const tool = source === 'tool' ? start.dataset.tool : undefined
  const backward = isBackward(selection)
  return { range: range.cloneRange(), text, itemId: start.dataset.transcriptItem ?? '', source, backward, ...(tool && { tool }) }
}

/** Whether the selection's focus (the caret) comes before its anchor. */
function isBackward(selection: Selection): boolean {
  const { anchorNode, focusNode } = selection
  if (!anchorNode || !focusNode) return false
  if (anchorNode === focusNode) return selection.focusOffset < selection.anchorOffset
  return !!(anchorNode.compareDocumentPosition(focusNode) & Node.DOCUMENT_POSITION_PRECEDING)
}

/** The item's element in the transcript. */
export function transcriptItemElement(container: ParentNode, itemId: string): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[data-transcript-item="${CSS.escape(itemId)}"]`)
}

/**
 * Where a quote is in the transcript again, starting in the item it was taken from (`start`) and running on into
 * the next ones when the selection spanned several: matched without whitespace (the selection's line breaks are not
 * the DOM's), on its first 300 characters for a long or cut passage. Null when it is no longer there (a fold closed).
 */
export function findQuote(container: HTMLElement, start: HTMLElement, quote: string): Range | null {
  const wanted = quote.replace(/…$/, '').replace(/\s+/g, '').slice(0, 300)
  if (!wanted) return null
  const offsets: Array<{ node: Text; offset: number }> = []
  let flat = ''
  /** The length of `start`'s own text, once the walk has left it: a match must begin there. */
  let startLength: number | null = null
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
  })
  walker.currentNode = start
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (startLength === null && !start.contains(node)) startLength = flat.length
    if (startLength !== null && flat.length >= startLength + wanted.length) break
    for (let i = 0; i < node.data.length; i++) {
      if (/\s/.test(node.data[i])) continue
      flat += node.data[i]
      offsets.push({ node, offset: i })
    }
  }
  const index = flat.indexOf(wanted)
  if (index === -1 || index >= (startLength ?? flat.length)) return null
  const first = offsets[index]
  const last = offsets[index + wanted.length - 1]
  const range = document.createRange()
  range.setStart(first.node, first.offset)
  range.setEnd(last.node, last.offset + 1)
  return range
}

/** Paints `range` as the passage being replied to (or clears it). */
export function paintQuote(range: Range | null) {
  if (typeof CSS === 'undefined' || !CSS.highlights) return
  if (range) CSS.highlights.set(QUOTE_HIGHLIGHT, new Highlight(range))
  else CSS.highlights.delete(QUOTE_HIGHLIGHT)
}

/** Whether the passage painted now is `range`. */
export function paintedQuote(range: Range): boolean {
  return typeof CSS !== 'undefined' && !!CSS.highlights?.get(QUOTE_HIGHLIGHT)?.has(range)
}

interface Box {
  left: number
  top: number
  width: number
  height: number
}

/**
 * Where the caret of a selection is, from its line boxes (`Range.getClientRects`): the first line's left edge when it
 * was selected upward, the last line's right edge otherwise, as a zero-width box of that line. Null with no line.
 */
export function caretRect(rects: readonly Box[], backward: boolean): DOMRect | null {
  const lines = rects.filter((r) => r.width > 0 && r.height > 0)
  const line = backward ? lines[0] : lines.at(-1)
  if (!line) return null
  const x = backward ? line.left : line.left + line.width
  const { top, height } = line
  const rect = { x, y: top, left: x, right: x, top, bottom: top + height, width: 0, height }
  return { ...rect, toJSON: () => rect }
}

/**
 * The caret of a selection measured on its words: the selected part of the last text it holds (the first when selected
 * upward), controls and blank text left out. A whole message selected (a triple-click, a drag past its end) ends in
 * the next block and spans the message's action row, whose full-width box would otherwise be taken for its last line.
 * Walks from the caret's end only: it runs on every position update. Null when no word of the range is laid out.
 */
function wordsCaret(range: Range, backward: boolean): DOMRect | null {
  const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT)
  const step = () => (backward ? walker.nextNode() : walker.previousNode())
  let node = textAt(walker, backward ? range.startContainer : range.endContainer, backward ? range.startOffset : range.endOffset, backward)
  for (; node && range.intersectsNode(node); node = step()) {
    if (!(node instanceof Text) || node.parentElement?.closest(SKIP)) continue
    let start = node === range.startContainer ? range.startOffset : 0
    let end = node === range.endContainer ? range.endOffset : node.length
    while (start < end && /\s/.test(node.data[start])) start++
    while (end > start && /\s/.test(node.data[end - 1])) end--
    if (start === end) continue
    const words = document.createRange()
    words.setStart(node, start)
    words.setEnd(node, end)
    const caret = caretRect([...words.getClientRects()], backward)
    if (caret) return caret
  }
  return null
}

/**
 * The first text node to look at from a boundary, toward the inside of the range: the boundary's own text, else the
 * text just before it (at the range's end) or just after it (at its start). Leaves `walker` on it.
 */
function textAt(walker: TreeWalker, container: Node, offset: number, forward: boolean): Node | null {
  if (container instanceof Text) return (walker.currentNode = container)
  const child = container.childNodes[offset]
  if (child) {
    if (forward && child instanceof Text) return (walker.currentNode = child)
    walker.currentNode = child
    return forward ? walker.nextNode() : walker.previousNode()
  }
  // At the container's end: from its last descendant.
  let last: Node = container
  while (last.lastChild) last = last.lastChild
  if (!forward && last instanceof Text) return (walker.currentNode = last)
  walker.currentNode = last
  return forward ? walker.nextNode() : walker.previousNode()
}

/** A Radix `virtualRef` at a selection's caret, measured again on every position update (the transcript scrolls). */
export function caretRef(selection: Pick<TranscriptSelection, 'range' | 'backward'> | null | undefined) {
  if (!selection) return null
  const { range, backward } = selection
  return {
    current: {
      getBoundingClientRect: () =>
        wordsCaret(range, backward) ?? caretRect([...range.getClientRects()], backward) ?? range.getBoundingClientRect()
    }
  }
}

// ---- revealing a quoted item -------------------------------------------------

/**
 * One chat's channel for showing an item of its transcript (`useRevealItem`): its folds and rows open when an item
 * they hold is asked for. Per chat, since every open chat stays mounted and item ids are only unique within a chat.
 */
export interface Revealer {
  /** Asks the folds and rows holding `itemId` to open. */
  reveal(itemId: string): void
  /** The item a reveal asked for just now, if any: a row that mounts because its fold opened opens too. */
  pending(): string | null
  listen(listener: (itemId: string) => void): () => void
}

export function createRevealer(): Revealer {
  const listeners = new Set<(itemId: string) => void>()
  let revealing: { itemId: string; until: number } | null = null
  return {
    reveal(itemId) {
      revealing = { itemId, until: Date.now() + 1000 }
      for (const listener of listeners) listener(itemId)
    },
    pending: () => (revealing && revealing.until > Date.now() ? revealing.itemId : null),
    listen(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}

/** The chat's `Revealer`, given to its transcript. */
export const RevealContext = createContext<Revealer | null>(null)

/**
 * A sent reply's passage shown again: the folds holding it opened, the transcript scrolled to it (through
 * `scrollToMessage` first, which stops the scroller following the end) and the passage painted for a moment.
 * Looked for a few times while the folds that held it open, one inside the other. False when the item is gone.
 */
export function revealQuote(
  container: HTMLElement,
  revealer: Revealer,
  quote: { itemId: string; quote: string },
  scrollToMessage?: (messageId: string) => void
): Promise<boolean> {
  revealer.reveal(quote.itemId)
  return new Promise((resolve) => {
    let tries = 0
    const look = () => {
      const element = transcriptItemElement(container, quote.itemId)
      const range = element && findQuote(container, element, quote.quote)
      if (!range && tries++ < 10) return void setTimeout(look, 50)
      if (!element) return resolve(false)
      const block = element.closest<HTMLElement>('[data-message-id]')?.dataset.messageId
      if (block) scrollToMessage?.(block)
      const target = range?.startContainer.parentElement ?? element
      requestAnimationFrame(() => target.scrollIntoView({ block: 'center', behavior: 'smooth' }))
      resolve(true)
      if (!range) return
      paintQuote(range)
      setTimeout(() => paintedQuote(range) && paintQuote(null), 1800)
    }
    setTimeout(look, 30)
  })
}

/** The attributes that make an item of the transcript quotable (on its root element). */
export function quoteMark(itemId: string, source: Exclude<QuoteSource, 'mixed'>, tool?: string) {
  return { 'data-transcript-item': itemId, 'data-transcript-source': source, ...(tool && { 'data-tool': tool }) }
}
