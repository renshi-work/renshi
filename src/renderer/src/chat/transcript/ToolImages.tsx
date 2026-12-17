import { memo, useState } from 'react'
import { ImageOffIcon, WrenchIcon } from 'lucide-react'
import { ImageLightbox } from '@/components/ImageLightbox'
import { toolLabel } from '@/chat/transcript/tool-labels'
import { lostReason, thumbnailSize, thumbnails, turnImages, type CallImage } from '@/chat/transcript/tool-images'
import type { Turn } from '@/chat/transcript/transcript'
import { toolImageUrl } from '@/lib/artifacts'

const TILE = 'flex h-26 min-w-20 shrink flex-col items-center justify-center gap-1.5 overflow-hidden rounded-lg border border-dashed px-2 text-center text-xs text-muted-foreground'
const BUTTON = 'cursor-pointer overflow-hidden rounded-lg border bg-muted outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'

/** The images of a turn above its answer: a row of thumbnails for each MCP tool that returned some, under its name. */
export const TurnImages = memo(function TurnImages({ turn, sessionId }: { turn: Turn; sessionId: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {turnImages(turn).map(({ name, images }) => (
        <div key={name} role="group" aria-label={toolLabel(name)} data-quote-skip className="flex min-w-0 flex-col gap-2">
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <WrenchIcon className="size-3.5 shrink-0" />
            <span className="min-w-0 truncate font-medium">{toolLabel(name)}</span>
            {images.length > 1 && <span className="shrink-0">· {images.length} images</span>}
          </div>
          <ToolThumbnails title={toolLabel(name)} images={images} sessionId={sessionId} />
        </div>
      ))}
    </div>
  )
})

/** Images a tool returned, side by side on one line: four at most, then "+N"; each opens the large view, which holds them all. */
export function ToolThumbnails({ title, images, sessionId }: { title: string; images: CallImage[]; sessionId: string }) {
  const [open, setOpen] = useState<number | null>(null)
  const { shown, more, moreAt, kept } = thumbnails(images)
  const alone = images.length === 1
  return (
    <div data-quote-skip className="flex min-w-0 gap-2">
      {shown.map(({ id, image, at }, i) =>
        'lost' in image ? (
          <MissingTile key={id} title="Not kept" reason={lostReason(image)} width={thumbnailSize(image, alone).width} />
        ) : (
          <Thumbnail
            key={id}
            src={toolImageUrl(sessionId, image.file)}
            label={alone ? 'Open image' : `Open image ${i + 1} of ${images.length}`}
            {...thumbnailSize(image, alone)}
            onOpen={() => setOpen(at ?? null)}
          />
        )
      )}
      {more > 0 && (
        <button
          type="button"
          aria-label={more === 1 ? '1 more image' : `${more} more images`}
          disabled={moreAt === undefined}
          className={`${BUTTON} h-26 w-14 shrink-0 text-2sm font-medium tabular-nums`}
          onClick={() => setOpen(moreAt ?? null)}
        >
          +{more}
        </button>
      )}
      <ImageLightbox
        images={kept.map(({ image, asked }) => ({
          src: toolImageUrl(sessionId, image.file),
          title,
          description: [asked, `${image.width} × ${image.height}`].filter(Boolean).join(' · '),
          width: image.width,
          height: image.height
        }))}
        index={open}
        onIndexChange={setOpen}
      />
    </div>
  )
}

/** One image, its place taken before it loads. It gives up width in a narrow chat, never height: cut from its top left, where a screen says the most. */
function Thumbnail({ src, label, width, height, onOpen }: { src: string; label: string; width: number; height: number; onOpen: () => void }) {
  const [broken, setBroken] = useState(false)
  if (broken) return <MissingTile title="Not available" reason="the file is gone" width={width} />
  return (
    <button type="button" aria-label={label} className={`${BUTTON} min-w-10 shrink`} style={{ width, height }} onClick={onOpen}>
      <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-cover object-top-left" onError={() => setBroken(true)} />
    </button>
  )
}

/** In the place of an image there is no file for: not an error, the agent had it. */
function MissingTile({ title, reason, width }: { title: string; reason: string; width: number }) {
  return (
    <div className={TILE} style={{ width }}>
      <ImageOffIcon className="size-4 shrink-0" />
      <span>
        {title}
        <br />
        {reason}
      </span>
    </div>
  )
}
