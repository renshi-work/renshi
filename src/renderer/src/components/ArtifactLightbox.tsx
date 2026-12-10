import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { artifactFileUrl } from '@/lib/artifacts'

export interface LightboxImage {
  /** File inside the artifact's folder. */
  file: string
  title: string
  description?: string
}

/** Full-size view of an artifact's screenshots, in the app; arrows (and ← →) step through several. */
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
  const image = index === null ? undefined : images[index]
  const go = (step: number) => {
    if (index === null) return
    const next = index + step
    if (next >= 0 && next < images.length) onIndexChange(next)
  }

  return (
    <Dialog open={!!image} onOpenChange={(open) => !open && onIndexChange(null)}>
      <DialogContent
        className="flex max-h-11/12 flex-col gap-3 sm:max-w-6xl"
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') go(-1)
          else if (e.key === 'ArrowRight') go(1)
        }}
      >
        <DialogHeader className="pr-8">
          <DialogTitle className="truncate">{image?.title}</DialogTitle>
          <DialogDescription className={image?.description ? 'truncate' : 'sr-only'}>
            {image?.description ?? 'Screenshot captured in the browser'}
          </DialogDescription>
        </DialogHeader>
        {image && (
          <img
            src={artifactFileUrl(sessionId, artifactId, image.file)}
            alt={image.title}
            className="min-h-0 w-full rounded-md border bg-muted object-contain"
          />
        )}
        {images.length > 1 && index !== null && (
          <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground tabular-nums">
            <Button variant="outline" size="icon-sm" aria-label="Previous screenshot" disabled={index === 0} onClick={() => go(-1)}>
              <ChevronLeftIcon />
            </Button>
            {index + 1} / {images.length}
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Next screenshot"
              disabled={index === images.length - 1}
              onClick={() => go(1)}
            >
              <ChevronRightIcon />
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
