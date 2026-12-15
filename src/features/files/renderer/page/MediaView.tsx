import { useState } from 'react'
import { NotText } from './NotText'
import type { OpenElsewhere } from './types'
import type { FileView } from './views'

/** A picture, PDF, video or sound, loaded from `src` (the app's own address for it). */
export function MediaView({ view, name, src, onOpenImage, elsewhere }: { view: Exclude<FileView, 'markdown' | 'csv' | 'text'>; name: string; src: string; onOpenImage?: () => void; elsewhere: OpenElsewhere }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <NotText name={name} elsewhere={elsewhere}>
        {view === 'image' ? 'The picture could not be shown' : 'This file cannot be played here'}
      </NotText>
    )
  }
  const onError = () => setFailed(true)
  switch (view) {
    case 'image': {
      const image = <img src={src} alt={name} onError={onError} className="max-h-full max-w-full rounded-lg border bg-muted object-contain" />
      return (
        <div className="flex min-h-0 flex-1 items-start overflow-y-auto p-4">
          {onOpenImage ? (
            <button type="button" aria-label="View full size" className="flex max-h-full max-w-full rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50" onClick={onOpenImage}>
              {image}
            </button>
          ) : (
            image
          )}
        </div>
      )
    }
    case 'pdf':
      return (
        <div className="flex min-h-0 flex-1 p-4">
          <iframe src={src} title={name} className="min-h-0 w-full flex-1 rounded-lg border bg-muted" />
        </div>
      )
    case 'video':
      return (
        <div className="flex min-h-0 flex-1 overflow-y-auto p-4">
          <video controls preload="metadata" src={src} aria-label={name} onError={onError} className="mx-auto max-h-full max-w-full self-start rounded-lg border bg-muted" />
        </div>
      )
    case 'audio':
      return (
        <div className="flex min-h-0 flex-1 p-4">
          <audio controls preload="metadata" src={src} aria-label={name} onError={onError} className="mx-auto w-full max-w-md self-start" />
        </div>
      )
  }
}
