import { useEffect, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router'
import { toast } from '@renshi/ui'
import { asAdoError } from './parts'

/**
 * The last change made by a pick or a drag (a state, an assignee, a sprint, a place in the backlog), said by nothing:
 * ⌘Z (Ctrl+Z) outside a text field, or Undo in that work item's menu, takes it back. One step, on the page it was made
 * on: undoing it, or opening another page, forgets it. What Azure DevOps refuses then is said.
 */
export interface Change {
  item: number
  /** After "Undo": "state change", "move to Sprint 42". */
  label: string
  undo: () => Promise<unknown>
}

let last: Change | undefined
const listeners = new Set<() => void>()
const set = (change: Change | undefined) => {
  last = change
  for (const l of listeners) l()
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

/** Once Azure DevOps took the change. */
export const remember = (change: Change) => set(change)

export function undoLast() {
  const change = last
  if (!change) return
  set(undefined)
  change.undo().catch((e: unknown) => toast.error(asAdoError(e).message, { description: asAdoError(e).said.join(' ') || undefined }))
}

/** The change Undo takes back, if it is `item`'s. */
export function useUndoable(item: number): Change | undefined {
  const change = useSyncExternalStore(subscribe, () => last)
  return change?.item === item ? change : undefined
}

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform)
export const UNDO_KEY = IS_MAC ? '⌘Z' : 'Ctrl+Z'

/**
 * ⌘Z (Ctrl+Z) for the shell, which Renshi's Edit › Undo sends the page focused as that key. A text field, a dialog or
 * an open menu keeps it, so does nothing to undo: unprevented, it goes back to Renshi for the field's own undo.
 */
export function useUndoKey() {
  const { pathname } = useLocation()
  useEffect(() => set(undefined), [pathname])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!last || e.defaultPrevented || e.key.toLowerCase() !== 'z' || e.shiftKey || e.altKey || !(IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)) return
      if ((e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return
      e.preventDefault()
      undoLast()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
