import { useState, type ReactNode } from 'react'
import { GlobeIcon } from 'lucide-react'
import { useFavicon, type LinkAuthor } from './use-favicon'

/** The box of the icon in front of a link in the chat thread: its site's, or the logo of the app that opens it. */
export function LinkIcon({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden className="mr-1 inline-block size-4 align-text-bottom select-none">
      {children}
    </span>
  )
}

/** The site's icon in front of a link in the chat thread; a globe until it arrives, when there is none, or when it may not be asked (see `useFavicon`). */
export function LinkFavicon({ url, author }: { url: string; author: LinkAuthor }) {
  const icon = useFavicon(url, author)
  const [broken, setBroken] = useState<string>()
  return (
    <LinkIcon>
      {icon && broken !== icon ? (
        <img src={icon} alt="" draggable={false} className="size-full rounded-xs object-contain" onError={() => setBroken(icon)} />
      ) : (
        <GlobeIcon className="size-full text-muted-foreground" />
      )}
    </LinkIcon>
  )
}
