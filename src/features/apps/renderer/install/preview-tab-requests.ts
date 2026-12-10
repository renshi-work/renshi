import type { PreviewLinkTab } from '../../shared'

/**
 * A chip in the agent's answer asks an app's preview for a tab (`renshi://preview/<artifact>/<tab>`). The preview may
 * not be mounted yet (the workspace was on another tab): the request waits for it, once.
 */
const waiting = new Map<string, PreviewLinkTab>()
const listeners = new Set<(artifactId: string, tab: PreviewLinkTab) => void>()

export function requestPreviewTab(artifactId: string, tab: PreviewLinkTab) {
  waiting.set(artifactId, tab)
  listeners.forEach((l) => l(artifactId, tab))
}

/** The tab asked for this preview before it mounted, taken once. */
export function takePreviewTabRequest(artifactId: string): PreviewLinkTab | undefined {
  const tab = waiting.get(artifactId)
  waiting.delete(artifactId)
  return tab
}

export function onPreviewTabRequest(listener: (artifactId: string, tab: PreviewLinkTab) => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
