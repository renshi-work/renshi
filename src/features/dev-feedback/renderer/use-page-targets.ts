import { useCallback, useEffect, useRef, useState } from 'react'
import { elementText, targetStatus, type FeedbackNote, type FeedbackTarget, type TargetStatus } from './feedback-notes'

// How far a note card reaches over the corner of its element.
const CORNER_OVERLAP = 12
const EDGE_GAP = 4
// Screens change without a scroll or a resize (tabs, streaming chat, a hot
// reload), so the elements are also looked up again on a timer.
const RECHECK_MS = 500

export function findTarget(target?: FeedbackTarget): Element | null {
  if (!target) return null
  try {
    return document.querySelector(target.selector)
  } catch {
    // A stored selector that no longer parses finds nothing.
    return null
  }
}

function sameStatuses(a: Record<string, TargetStatus>, b: Record<string, TargetStatus>): boolean {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key])
}

/**
 * Follows the elements the given notes point at on the current screen.
 * Returns the status of each element, a ref callback that keeps a note card
 * pinned to the top right corner of its element, and one that keeps an
 * outline box over the element.
 */
export function usePageTargets(notes: FeedbackNote[], markersShown: boolean) {
  const [statuses, setStatuses] = useState<Record<string, TargetStatus>>({})
  const markers = useRef(new Map<string, HTMLElement>())
  const outlines = useRef(new Map<string, HTMLElement>())

  useEffect(() => {
    let frame = 0
    const place = () => {
      const next: Record<string, TargetStatus> = {}
      const perSelector = new Map<string, number>()
      for (const note of notes) {
        if (!note.target) continue
        const element = findTarget(note.target)
        const rect = element?.getBoundingClientRect()
        // An element inside a closed tab or menu has no box: it counts as gone.
        const visible = !!element && !!rect && rect.width + rect.height > 0
        next[note.id] = targetStatus(note.target, visible ? elementText(element) : null)

        const box = outlines.current.get(note.id)
        if (box) {
          box.hidden = !visible
          if (visible) {
            box.style.top = `${rect.top}px`
            box.style.left = `${rect.left}px`
            box.style.width = `${rect.width}px`
            box.style.height = `${rect.height}px`
          }
        }

        const marker = markers.current.get(note.id)
        if (!marker) continue
        marker.hidden = !visible
        if (!visible) continue
        // Notes on one element stack downwards instead of on top of each other.
        const stacked = perSelector.get(note.target.selector) ?? 0
        perSelector.set(note.target.selector, stacked + marker.offsetHeight + EDGE_GAP)
        const maxLeft = window.innerWidth - marker.offsetWidth - EDGE_GAP
        const left = Math.min(rect.right - CORNER_OVERLAP, maxLeft)
        const top = Math.max(rect.top - CORNER_OVERLAP + stacked, EDGE_GAP)
        marker.style.top = `${top}px`
        marker.style.left = `${Math.max(left, EDGE_GAP)}px`
      }
      setStatuses((previous) => (sameStatuses(previous, next) ? previous : next))
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(place)
    }
    schedule()
    const timer = window.setInterval(schedule, RECHECK_MS)
    window.addEventListener('scroll', schedule, true)
    window.addEventListener('resize', schedule)
    return () => {
      cancelAnimationFrame(frame)
      window.clearInterval(timer)
      window.removeEventListener('scroll', schedule, true)
      window.removeEventListener('resize', schedule)
    }
  }, [notes, markersShown])

  const registerMarker = useCallback(
    (noteId: string) => (element: HTMLElement | null) => {
      if (element) markers.current.set(noteId, element)
      else markers.current.delete(noteId)
    },
    []
  )

  const registerOutline = useCallback(
    (noteId: string) => (element: HTMLElement | null) => {
      if (element) outlines.current.set(noteId, element)
      else outlines.current.delete(noteId)
    },
    []
  )

  return { statuses, registerMarker, registerOutline }
}
