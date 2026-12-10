import type { ReactNode } from 'react'

/** The picture in front of a list row (ListRow `leading`): the image when there is one, else the icon. */
export function ListRowThumbnail({ src, children }: { src?: string | null; children: ReactNode }) {
  return (
    <span className="flex h-9 w-14 shrink-0 items-center justify-center overflow-hidden rounded-sm border bg-muted text-muted-foreground">
      {src ? <img src={src} alt="" draggable={false} className="size-full object-cover object-top" /> : children}
    </span>
  )
}
