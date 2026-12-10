import { createContext, useContext, type ComponentType, type ReactNode } from 'react'

/**
 * What a chip in the chat that opens an artifact needs (`renshi://preview/…` links of the apps being built): the
 * session on screen, a way to show one of its artifacts in the workspace (opened if collapsed), and the apps' chip
 * itself (core's markdown never imports the apps). SessionView gives it.
 */
export interface ArtifactReveal {
  sessionId: string
  reveal: (artifactId: string) => void
  PreviewLinkChip: ComponentType<{ artifactId: string; tab: 'notifications'; children: ReactNode }>
}

export const ArtifactRevealContext = createContext<ArtifactReveal | null>(null)

export const useArtifactReveal = () => useContext(ArtifactRevealContext)
