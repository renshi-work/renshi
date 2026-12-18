import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { nearestKept, treeKeyMove, typeAhead, type TreeKeyRow } from './tree-keys'

/** How long typed letters keep adding up to one name (type-ahead). */
const TYPEAHEAD_MS = 600

/**
 * The keyboard of a `role="tree"`: one tab stop (roving tabindex: the row focused last, else the one on screen), the
 * keys of `treeKeyMove`, type-ahead. The row on screen stays in view, whatever opened it. `rows` are the rows the
 * keyboard reaches, in order; each row takes `register`, `tabStop` and `setFocusKey` (TreeRow).
 */
export function useTreeKeys({
  rows,
  activeKey,
  onFold,
  onActivate,
  onKey
}: {
  rows: TreeKeyRow[]
  /** The row on screen. */
  activeKey: string | null
  onFold: (key: string, open: boolean) => void
  onActivate: (key: string) => void
  /** Another key on a row (F2; `e` for its modifiers); true when it was handled. */
  onKey?: (key: string, rowKey: string, e: KeyboardEvent<HTMLElement>) => boolean
}) {
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const elements = useRef(new Map<string, HTMLElement>())
  const typed = useRef({ text: '', at: 0 })
  const shown = (key: string | null) => !!key && rows.some((r) => r.key === key)
  const tabStop = shown(focusKey) ? focusKey : shown(activeKey) ? activeKey : (rows[0]?.key ?? null)

  useEffect(() => {
    if (activeKey) elements.current.get(activeKey)?.scrollIntoView({ block: 'nearest' })
  }, [activeKey])

  const focus = (key: string | null | undefined) => {
    if (!key) return
    setFocusKey(key)
    elements.current.get(key)?.focus()
  }

  // The row with the focus left the tree (its file was deleted): the next one has it.
  const lost = useRef<string | null>(null)
  const order = useRef<string[]>([])
  useLayoutEffect(() => {
    const keys = rows.map((r) => r.key)
    if (lost.current !== null) focus(nearestKept(order.current, lost.current, keys))
    lost.current = null
    order.current = keys
  })

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const rowKey = (e.target as HTMLElement).dataset.key
    const at = rows.findIndex((r) => r.key === rowKey)
    if (!rowKey || at < 0) return
    const letter = e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey
    const move = treeKeyMove(rows, at, e.key)
    if (move) {
      if ('focus' in move) focus(move.focus)
      else if ('fold' in move) onFold(move.fold, move.open)
      else onActivate(move.activate)
    } else if (!onKey?.(e.key, rowKey, e)) {
      if (!letter) return
      const text = (e.timeStamp - typed.current.at < TYPEAHEAD_MS ? typed.current.text : '') + e.key
      typed.current = { text, at: e.timeStamp }
      focus(typeAhead(rows, at, text))
    }
    e.preventDefault()
    e.stopPropagation()
  }

  const register = (key: string, el: HTMLElement | null) => {
    if (el) {
      elements.current.set(key, el)
      // Given again in the same update: it never left.
      if (lost.current === key) lost.current = null
    } else {
      if (elements.current.get(key) === document.activeElement) lost.current = key
      elements.current.delete(key)
    }
  }

  /** The row with the keyboard, while it is shown. */
  return { tabStop, focusKey: shown(focusKey) ? focusKey : null, setFocusKey, focus, register, onKeyDown }
}
