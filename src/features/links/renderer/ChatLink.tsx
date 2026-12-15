import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { PopoverAnchor } from '@renshi/design/components/popover'
import { isWebUrl } from '../../../shared/core/links'
import { LinkCardPopover, openInDefaultBrowser, useLinkCard } from './LinkCard'
import { LinkFavicon } from './LinkFavicon'
import type { LinkAuthor } from './use-favicon'

/**
 * A link in the chat thread. Click opens it in the computer's default browser; with
 * `onOpenInApp` (the chat has Renshi's browser), ⌘/Ctrl-click opens it there instead. Resting on it
 * or right-clicking shows a card with the URL (only when the link's words are something else:
 * a labelled link; two lines at most, Copy link has all of it), those two choices (the default browser by
 * name), every installed browser ("Open in ▸", the default too) and Copy link. Anything but an http(s) URL is a plain link that goes nowhere.
 * A web link starts with its site's icon; `author` says who wrote it, which decides whether the
 * site may be contacted for it (`useFavicon`).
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
  const card = useLinkCard<string>()
  const linkRef = useRef<HTMLAnchorElement>(null)

  if (!web) {
    return (
      <a href={href} className={className} onClick={(e) => e.preventDefault()}>
        {children}
      </a>
    )
  }

  const onKeyDown = (e: KeyboardEvent<HTMLAnchorElement>) => {
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault()
      card.openMenu(href)
    }
  }

  return (
    <LinkCardPopover card={card} href={href} showUrl={linkText(children)?.trim() !== href} onOpenInApp={onOpenInApp} onEscaped={() => linkRef.current?.focus()}>
      <PopoverAnchor asChild>
        <a
          ref={linkRef}
          href={href}
          className={className}
          onClick={(e) => {
            e.preventDefault()
            card.close()
            if ((e.metaKey || e.ctrlKey) && onOpenInApp) onOpenInApp(href)
            else openInDefaultBrowser(href)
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
          <LinkFavicon url={href} author={author} />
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
