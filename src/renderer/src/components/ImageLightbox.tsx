import { useRef, type CSSProperties } from 'react'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'

export interface ShownImage {
  src: string
  title: string
  description?: string
  /** Its pixels, when known: its place is kept while it loads, and a small one stays small. */
  width?: number
  height?: number
}

/** Full-size view of images, in the app; arrows (and ← →) step through several. */
export function ImageLightbox({
  images,
  index,
  onIndexChange
}: {
  images: ShownImage[]
  /** The image shown, or null when closed. */
  index: number | null
  onIndexChange: (index: number | null) => void
}) {
  const image = index === null ? undefined : images[index]
  const opener = useRef<HTMLElement | null>(null)
  const go = (step: number) => {
    if (index === null) return
    const next = index + step
    if (next >= 0 && next < images.length) onIndexChange(next)
  }

  return (
    <Dialog open={!!image} onOpenChange={(open) => !open && onIndexChange(null)}>
      <DialogContent
        className="flex max-h-11/12 flex-col gap-3 sm:max-w-6xl"
        // The dialog has no trigger of its own: the thumbnail gets the focus back, not the page.
        onOpenAutoFocus={() => (opener.current = document.activeElement as HTMLElement | null)}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          opener.current?.focus()
        }}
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
            src={image.src}
            alt={image.title}
            width={image.width}
            height={image.height}
            // At most twice its size: an icon is not blown up to the window's.
            style={image.height ? ({ '--lightbox-max': `${image.height * 2}px` } as CSSProperties) : undefined}
            className="max-h-(--lightbox-max) min-h-0 w-full rounded-md border bg-muted object-contain"
          />
        )}
        {images.length > 1 && index !== null && (
          <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground tabular-nums">
            <Button variant="outline" size="icon-sm" aria-label="Previous image" disabled={index === 0} onClick={() => go(-1)}>
              <ChevronLeftIcon />
            </Button>
            {index + 1} / {images.length}
            <Button variant="outline" size="icon-sm" aria-label="Next image" disabled={index === images.length - 1} onClick={() => go(1)}>
              <ChevronRightIcon />
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
