import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { PopoverAnchor } from '@renshi/design/components/popover'
import { useLinkApps } from '@/lib/app-links'
import { isWebUrl } from '../../../shared/core/links'
import { LinkCardPopover, openLink, useLinkCard } from './LinkCard'
import { LinkFavicon, LinkIcon } from './LinkFavicon'
import type { LinkAuthor } from './use-favicon'

/**
 * A link in the chat thread. Click opens it in the computer's default browser; with
 * `onOpenInApp` (the chat has Renshi's browser), ⌘/Ctrl-click opens it there instead. Resting on it
 * or right-clicking shows a card with the URL (only when the link's words are something else:
 * a labelled link; two lines at most, Copy link has all of it), those two choices (the default browser by
 * name), every installed browser ("Open in ▸", the default too) and Copy link. Anything but an http(s) URL is a plain link that goes nowhere.
 * A link installed apps know (`useLinkApps`) opens in the first of them on a plain click; the card lists them first.
 * A web link starts with its site's icon; `author` says who wrote it, which decides whether the
 * site may be contacted for it (`useFavicon`). One an app knows starts with the app's logo, its site never asked.
 */
export function ChatLink({
  href,
  children,
  onOpenInApp,
  author,
  className
}: {
  href: string | undefined
  children: ReactNode
  author: LinkAuthor
  /** Opens the link in Renshi's browser (a new tab). Absent: the chat has no browser. */
  onOpenInApp?: (href: string) => void
  className?: string
}) {
  const web = isWebUrl(href)
  const apps = useLinkApps(href)
  const card = useLinkCard<string>()
  const linkRef = useRef<HTMLAnchorElement>(null)

  if (!web) {
    return (
      <a href={href} className={className} onClick={(e) => e.preventDefault()}>
        {children}
      </a>
    )
  }

  const words = linkText(children)?.trim()
  const onKeyDown = (e: KeyboardEvent<HTMLAnchorElement>) => {
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault()
      card.openMenu(href)
    }
  }

  return (
    <LinkCardPopover card={card} href={href} words={words} apps={apps} onOpenInApp={onOpenInApp} onEscaped={() => linkRef.current?.focus()}>
      <PopoverAnchor asChild>
        <a
          ref={linkRef}
          href={href}
          className={className}
          onClick={(e) => {
            e.preventDefault()
            card.close()
            // With ⌘/Ctrl a link stays in a browser, even without Renshi's.
            const modified = e.metaKey || e.ctrlKey
            if (modified && onOpenInApp) onOpenInApp(href)
            else openLink(href, words, modified ? [] : apps)
          }}
          onPointerEnter={(e) => {
            if (e.pointerType === 'touch') return
            card.keepOpen()
            if (!card.open) card.rest(href)
          }}
          onPointerLeave={card.leave}
          onContextMenu={(e) => {
            e.preventDefault()
            card.openMenu(href)
          }}
          onKeyDown={onKeyDown}
        >
          {apps[0] ? <LinkIcon>{apps[0].icon}</LinkIcon> : <LinkFavicon url={href} author={author} />}
          {children}
        </a>
      </PopoverAnchor>
    </LinkCardPopover>
  )
}

/** The words of a link whose children are plain text (a bare URL, a markdown label); null for anything richer. */
function linkText(children: ReactNode): string | null {
  if (typeof children === 'string' || typeof children === 'number') return String(children)
  if (Array.isArray(children) && children.every((c) => typeof c === 'string' || typeof c === 'number')) return children.join('')
  return null
}
