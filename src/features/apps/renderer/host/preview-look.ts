import { useSyncExternalStore } from 'react'
import type { PreviewLook } from '../../shared'
import { appsClient } from '../client'

/** The previews check_app shows at a width or in a theme of its own for its picture (by `appKey`), until it gives them back. */
const looks = new Map<string, PreviewLook>()
const listeners = new Set<() => void>()

// Heard before the preview's pane may be up: check_app says the look, then shows the preview.
appsClient.on('previewLook', ({ key, look }) => {
  if (look) looks.set(key, look)
  else looks.delete(key)
  for (const listener of listeners) listener()
})

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const usePreviewLook = (key: string): PreviewLook | undefined => useSyncExternalStore(subscribe, () => looks.get(key))
