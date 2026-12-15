import { useEffect, useMemo } from 'react'
import { FIND_LIMIT, NO_RESULT, coveredTop, matchBlock, reveal, type FindResult, type FindTarget, type TextMatch } from './find'

/*
 * Find in rendered text that is not an editor: the code, JSON and CSV views of a folder artifact. Matches are
 * DOM Ranges painted through the CSS Custom Highlight API (::highlight(renshi-find…) in globals.css), so the
 * markup (Shiki's spans, the table) is never touched. One block at a time: each [data-find-block] (a line, a
 * cell), skipping [data-find-skip] (line numbers). Colours only there: the current match has no outline.
 */

const HIGHLIGHTS = { all: 'renshi-find', current: 'renshi-find-current', range: 'renshi-find-range' } as const

interface DomMatch {
  range: Range
  groups: string[]
}

/** The text of a block and where each of its text nodes starts in it. */
function blockText(block: Element) {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.parentElement?.closest('[data-find-skip]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
  })
  const nodes: { node: Text; start: number }[] = []
  let text = ''
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push({ node: node as Text, start: text.length })
    text += (node as Text).data
  }
  return { text, nodes }
}

/** The text node and offset of a character offset in a block. */
function locate(nodes: { node: Text; start: number }[], offset: number, end: boolean) {
  let i = nodes.length - 1
  while (i > 0 && (end ? nodes[i].start >= offset : nodes[i].start > offset)) i--
  return { node: nodes[i].node, offset: offset - nodes[i].start }
}

function domFindTarget(root: HTMLElement, scroller: HTMLElement): FindTarget & { dispose(): void } {
  let pattern: RegExp | null = null
  let matches: DomMatch[] = []
  let current = -1
  let capped = false
  let limit: Range | null = null
  const listeners = new Set<() => void>()
  const notify = () => listeners.forEach((l) => l())

  const paint = () => {
    if (typeof CSS === 'undefined' || !CSS.highlights) return
    CSS.highlights.set(HIGHLIGHTS.all, new Highlight(...matches.filter((_, i) => i !== current).map((m) => m.range)))
    CSS.highlights.set(HIGHLIGHTS.current, new Highlight(...(matches[current] ? [matches[current].range] : [])))
    CSS.highlights.set(HIGHLIGHTS.range, new Highlight(...(limit ? [limit] : [])))
  }
  const inLimit = (r: Range) =>
    !limit || (limit.compareBoundaryPoints(Range.START_TO_START, r) <= 0 && limit.compareBoundaryPoints(Range.END_TO_END, r) >= 0)

  const run = () => {
    matches = []
    capped = false
    if (!pattern) return
    const blocks = root.querySelectorAll('[data-find-block]')
    for (const block of blocks.length ? blocks : [root]) {
      const { text, nodes } = blockText(block)
      if (!text) continue
      const found: TextMatch[] = []
      matchBlock(text, pattern, FIND_LIMIT + 1 - matches.length, found)
      for (const m of found) {
        const range = document.createRange()
        const start = locate(nodes, m.index, false)
        const end = locate(nodes, m.end, true)
        range.setStart(start.node, start.offset)
        range.setEnd(end.node, end.offset)
        if (inLimit(range)) matches.push({ range, groups: m.groups })
      }
      if (matches.length > FIND_LIMIT) break
    }
    if (matches.length > FIND_LIMIT) {
      matches = matches.slice(0, FIND_LIMIT)
      capped = true
    }
  }
  const revealCurrent = () => {
    const rect = matches[current]?.range.getBoundingClientRect()
    if (rect) reveal(scroller, rect.top, rect.bottom)
  }
  /** The first match whose bottom is on screen, under the find widget (or below it). */
  const firstOnScreen = () => {
    const top = scroller.getBoundingClientRect().top + coveredTop(scroller)
    return Math.max(0, matches.findIndex((m) => m.range.getBoundingClientRect().bottom > top))
  }

  // The view re-renders (Shiki's colours arrive after the plain text): search again, keeping the current match's place.
  let pending = 0
  const observer = new MutationObserver(() => {
    if (!pattern || pending) return
    pending = requestAnimationFrame(() => {
      pending = 0
      const at = current
      run()
      current = matches.length ? Math.min(Math.max(at, 0), matches.length - 1) : -1
      paint()
      notify()
    })
  })
  observer.observe(root, { childList: true, subtree: true, characterData: true })

  return {
    search(next) {
      pattern = next
      run()
      current = matches.length ? firstOnScreen() : -1
      paint()
      revealCurrent()
      notify()
    },
    step(offset) {
      if (matches.length === 0) return
      current = current < 0 ? (offset > 0 ? 0 : matches.length - 1) : (current + offset + matches.length) % matches.length
      paint()
      revealCurrent()
      notify()
    },
    setRange(on) {
      limit = null
      const selection = window.getSelection()
      if (on && selection && selection.rangeCount && !selection.isCollapsed) {
        const range = selection.getRangeAt(0)
        if (root.contains(range.commonAncestorContainer)) limit = range.cloneRange()
      }
      run()
      current = matches.length ? 0 : -1
      paint()
      notify()
      return !!limit
    },
    close() {
      const range = matches[current]?.range
      pattern = null
      limit = null
      matches = []
      current = -1
      paint()
      notify()
      scroller.focus({ preventScroll: true })
      if (range) {
        const selection = window.getSelection()
        selection?.removeAllRanges()
        selection?.addRange(range)
      }
    },
    selectionText() {
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed || !selection.rangeCount || !root.contains(selection.getRangeAt(0).commonAncestorContainer)) return ''
      return selection.toString()
    },
    result(): FindResult {
      return pattern ? { count: matches.length, index: current, capped } : NO_RESULT
    },
    marks() {
      const box = scroller.getBoundingClientRect()
      const height = scroller.scrollHeight || 1
      return matches.map((m, i) => ({ at: (m.range.getBoundingClientRect().top - box.top + scroller.scrollTop) / height, current: i === current }))
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    dispose() {
      observer.disconnect()
      cancelAnimationFrame(pending)
      if (typeof CSS !== 'undefined' && CSS.highlights) for (const name of Object.values(HIGHLIGHTS)) CSS.highlights.delete(name)
    }
  }
}

/** The FindTarget of rendered text: `root` holds the [data-find-block]s, `scroller` scrolls them. */
export function useDomFind(root: HTMLElement | null, scroller: HTMLElement | null): FindTarget | null {
  const target = useMemo(() => (root && scroller ? domFindTarget(root, scroller) : null), [root, scroller])
  useEffect(() => () => target?.dispose(), [target])
  return target
}
