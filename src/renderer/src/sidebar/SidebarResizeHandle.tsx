import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { useSidebar } from '@renshi/design/components/sidebar'
import { clampSidebarWidth, keyedSidebarWidth, SIDEBAR_WIDTH } from './sidebar-width'

interface Drag {
  pointer: number
  startX: number
  startWidth: number
  next: number
  frame: number
  wrapper: HTMLElement | null
  end: () => void
}

/**
 * The sidebar's right edge: drag it (200–400 px), double-click it or press Enter for 256 px, ← → by 16 px, Home / End.
 * While dragging, the width goes straight to the wrapper's `--sidebar-width` once a frame and only the release saves it,
 * so App (the root) does not re-render on every move. Hidden with the sidebar.
 */
export function SidebarResizeHandle({ width, onSave, onReset }: { width: number; onSave: (px: number) => void; onReset: () => void }) {
  const { state } = useSidebar()
  const drag = useRef<Drag | null>(null)
  // Hidden mid-drag (its shortcut, browser full screen): the edge goes, so the drag ends where it was.
  useEffect(() => {
    if (state !== 'expanded') drag.current?.end()
  }, [state])
  if (state !== 'expanded') return null

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || drag.current) return
    e.preventDefault()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const wrapper = el.closest<HTMLElement>('[data-slot=sidebar-wrapper]')
    if (wrapper) wrapper.dataset.resizing = ''
    const end = () => {
      const d = drag.current
      if (!d) return
      drag.current = null
      cancelAnimationFrame(d.frame)
      window.removeEventListener('blur', end)
      if (el.hasPointerCapture(d.pointer)) el.releasePointerCapture(d.pointer)
      if (d.wrapper) delete d.wrapper.dataset.resizing
      if (d.next !== d.startWidth) onSave(d.next)
      else {
        // Back where it started: React's props did not change, so it rewrites neither.
        d.wrapper?.style.setProperty('--sidebar-width', `${d.startWidth}px`)
        el.setAttribute('aria-valuenow', String(d.startWidth))
      }
    }
    drag.current = { pointer: e.pointerId, startX: e.clientX, startWidth: width, next: width, frame: 0, wrapper, end }
    window.addEventListener('blur', end)
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || e.pointerId !== d.pointer) return
    // The release went elsewhere (over the embedded browser's native view): no button held, the drag is over.
    if (!(e.buttons & 1)) return d.end()
    d.next = clampSidebarWidth(d.startWidth + e.clientX - d.startX)
    const el = e.currentTarget
    cancelAnimationFrame(d.frame)
    d.frame = requestAnimationFrame(() => {
      d.wrapper?.style.setProperty('--sidebar-width', `${d.next}px`)
      el.setAttribute('aria-valuenow', String(d.next))
    })
  }

  const onPointerEnd = () => drag.current?.end()

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = keyedSidebarWidth(e.key, width, e)
    if (next === undefined) return
    e.preventDefault()
    if (next === 'reset') onReset()
    else onSave(next)
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the sidebar"
      aria-valuenow={width}
      aria-valuemin={SIDEBAR_WIDTH.min}
      aria-valuemax={SIDEBAR_WIDTH.max}
      tabIndex={0}
      className="fixed inset-y-0 left-(--sidebar-width) z-20 -ml-1 w-2 cursor-col-resize outline-hidden app-no-drag after:absolute after:inset-y-0 after:right-1/2 after:w-px focus-visible:after:bg-ring"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onLostPointerCapture={onPointerEnd}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    />
  )
}
