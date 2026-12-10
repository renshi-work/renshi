import { useEffect, useSyncExternalStore } from 'react'
import type { FrameLinkState } from '../../shared/frame'
import { kitPort } from './kit-port'

/**
 * The chips of `renshi://` links in the page (a settings link, a preview's tab), as Renshi works them out: the page knows no
 * settings and no session, so it tells Renshi which links it shows and Renshi sends each one's look (renderer/host
 * frame-links.tsx). Null, or nothing yet: plain text, as outside a session.
 */
const states = new Map<string, FrameLinkState | null>()
const watchers = new Map<string, number>()
const listeners = new Set<() => void>()
let hearing = false

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

async function hear() {
  if (hearing) return
  hearing = true
  const port = await kitPort()
  port.on('link', ({ href, state }) => {
    states.set(href, state)
    for (const l of [...listeners]) l()
  })
}

async function watch(href: string, on: boolean) {
  const count = (watchers.get(href) ?? 0) + (on ? 1 : -1)
  if (count > 0) watchers.set(href, count)
  else watchers.delete(href)
  // The first chip of a link asks, the last one gone stops.
  if (on ? count === 1 : count === 0) (await kitPort()).tell('link', { href, watch: on })
}

export function useLinkState(href: string): FrameLinkState | null {
  useEffect(() => {
    void hear()
    void watch(href, true)
    return () => void watch(href, false)
  }, [href])
  return useSyncExternalStore(subscribe, () => states.get(href) ?? null)
}

/** The chip was pressed: Renshi opens what the link names (`rect`: where the chip is, for a variable's value field). */
export async function openLink(href: string, el: Element | null) {
  const r = el?.getBoundingClientRect()
  ;(await kitPort()).tell('openLink', { href, rect: { x: r?.x ?? 0, y: r?.y ?? 0, width: r?.width ?? 0, height: r?.height ?? 0 } })
}
