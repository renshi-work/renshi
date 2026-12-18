import { ImageLightbox } from '@/components/ImageLightbox'
import { artifactFileUrl } from '@/lib/artifacts'

export interface LightboxImage {
  /** File inside the artifact's folder. */
  file: string
  title: string
  description?: string
}

/** `ImageLightbox` on an artifact's screenshots. */
export function ArtifactLightbox({
  sessionId,
  artifactId,
  images,
  index,
  onIndexChange
}: {
  sessionId: string
  artifactId: string
  images: LightboxImage[]
  /** The image shown, or null when closed. */
  index: number | null
  onIndexChange: (index: number | null) => void
}) {
  const shown = images.map(({ file, title, description }) => ({ src: artifactFileUrl(sessionId, artifactId, file), title, description }))
  return <ImageLightbox images={shown} index={index} onIndexChange={onIndexChange} />
}
