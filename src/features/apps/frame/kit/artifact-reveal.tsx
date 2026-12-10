import { createContext, type ReactNode } from 'react'
import { previewTabLink, type PreviewLinkTab } from '../../shared'
import type { ArtifactReveal } from '@/lib/artifact-reveal'
import { FrameLinkChip } from './LinkChip'

/**
 * `lib/artifact-reveal.ts` in the app's frame (main/frame-bundle.ts swaps it in): a `renshi://preview/…` link in the page
 * is a chip whenever Renshi, around the page, has a session to open it in (renderer/host/frame-links.tsx says so).
 */
export type { ArtifactReveal }

function PreviewLinkChip({ artifactId, tab, children }: { artifactId: string; tab: PreviewLinkTab; children: ReactNode }) {
  return <FrameLinkChip href={previewTabLink({ artifactId }, tab)}>{children}</FrameLinkChip>
}

const reveal: ArtifactReveal = { sessionId: '', reveal: () => {}, PreviewLinkChip }

export const ArtifactRevealContext = createContext<ArtifactReveal | null>(reveal)

export const useArtifactReveal = () => reveal
