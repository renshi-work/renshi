import { useState } from 'react'
import { PREFS, readPref, writePref } from '@/lib/prefs'
import { clampSidebarWidth, parseSidebarWidth, SIDEBAR_WIDTH } from './sidebar-width'

/**
 * The app sidebar's width (sessions and Settings alike): read once, saved when a drag ends or a key moves the edge;
 * `reset` puts back the default and forgets the saved width.
 */
export function useSidebarWidth() {
  const [width, setWidth] = useState(() => readPref(PREFS.sidebarWidth, parseSidebarWidth, SIDEBAR_WIDTH.default))
  const save = (px: number) => {
    const next = clampSidebarWidth(px)
    setWidth(next)
    writePref(PREFS.sidebarWidth, String(next))
  }
  const reset = () => {
    setWidth(SIDEBAR_WIDTH.default)
    writePref(PREFS.sidebarWidth, null)
  }
  return { width, save, reset }
}
