import { useState } from 'react'
import { GlobeIcon } from 'lucide-react'
import { useFavicon, type LinkAuthor } from './use-favicon'

/** The site's icon in front of a link in the chat thread; a globe until it arrives, when there is none, or when it may not be asked (see `useFavicon`). */
export function LinkFavicon({ url, author }: { url: string; author: LinkAuthor }) {
  const icon = useFavicon(url, author)
  const [broken, setBroken] = useState<string>()
  return (
    <span aria-hidden className="mr-1 inline-block size-4 align-text-bottom select-none">
      {icon && broken !== icon ? (
        <img src={icon} alt="" draggable={false} className="size-full rounded-xs object-contain" onError={() => setBroken(icon)} />
      ) : (
        <GlobeIcon className="size-full text-muted-foreground" />
      )}
    </span>
  )
}
