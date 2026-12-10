import { useSyncExternalStore } from 'react'

/** Chromium's Window Controls Overlay API (not in TypeScript's DOM types yet). */
interface WindowControlsOverlay extends EventTarget {
  readonly visible: boolean
}

const overlay = (navigator as Navigator & { windowControlsOverlay?: WindowControlsOverlay }).windowControlsOverlay

function subscribe(onChange: () => void) {
  overlay?.addEventListener('geometrychange', onChange)
  return () => overlay?.removeEventListener('geometrychange', onChange)
}

const visible = () => overlay?.visible ?? false

/**
 * Whether the OS draws the window controls over the page (Windows and Linux, see
 * `titleBarOverlay` in src/main/index.ts); false on macOS and in full screen.
 */
export function useWindowControlsOverlay(): boolean {
  return useSyncExternalStore(subscribe, visible)
}
