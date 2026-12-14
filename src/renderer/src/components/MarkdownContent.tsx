import { Children, createContext, isValidElement, memo, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { ImageIcon } from 'lucide-react'
import type { Components } from 'react-markdown'
import Markdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { isSettingsLink, parseSettingsLink } from '../../../shared/core/settings-links'
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle
} from '@renshi/design/components/code-block'
import { ChatLink } from '../../../features/links/renderer'
import { parsePreviewTabLink } from '../../../features/apps/shared'
import { useArtifactReveal } from '@/lib/artifact-reveal'
import { SettingsLinkChip } from '@/settings/SettingsLinkChip'
import { useHighlightedCode } from '@/hooks/use-highlighted-code'
import { RAW_HTML_PLUGINS } from '@/lib/markdown-html'
import { cn } from '@/lib/utils'

const REMARK_PLUGINS = [remarkGfm]
/** Set inside a link: an image there (a README's badge) is not a second link, nested `<a>`s open both on a click. */
const InsideLink = createContext(false)
// The default drops unknown protocols, settings and preview links included.
const urlTransform = (url: string) => (isSettingsLink(url) || parsePreviewTabLink(url) ? url : defaultUrlTransform(url))

/**
 * Assistant markdown. Web links are `ChatLink`s (written by the agent: only sites the user gave get
 * their icon, see `useFavicon`; default browser on click, Renshi's browser on
 * ⌘/Ctrl-click when `onOpenInApp` is given); `renshi://settings/…` links are settings chips, `renshi://preview/…` ones open
 * an app being built's tab. An image is a link to it
 * (its alt text, else its address) unless `images`: an agent's answer must not fetch a URL a prompt injection wrote
 * (the address can carry the user's data). Apps and the Marketplace's READMEs, written by the app's author, pass it.
 * Raw HTML shows as text unless `html`: then a sanitised subset renders (`RAW_HTML_PLUGINS`), for files the user
 * opens (Files), never an agent's answer; its images still follow `images`.
 * Memoized: react-markdown parses on every render, so it renders again only when its props change.
 */
export const MarkdownContent = memo(function MarkdownContent({
  text,
  onOpenInApp,
  className,
  images = false,
  html = false
}: {
  text: string
  onOpenInApp?: (href: string) => void
  className?: string
  /** Show images (`<img>`, fetched at once). Only for text the user or an app's author wrote, never an agent's. */
  images?: boolean
  /** Render raw HTML, sanitised (GitHub's subset). Only for files the user opens. */
  html?: boolean
}) {
  // The components stay the same across renders: a new `a` each time would remount every link,
  // closing a settings chip's popover (or a link's card) as soon as anything re-renders the chat.
  const openInApp = useRef(onOpenInApp)
  useLayoutEffect(() => {
    openInApp.current = onOpenInApp
  })
  // Whether there is a browser decides the card's rows, so that one is read on render.
  const hasApp = !!onOpenInApp
  const components = useMemo<Components>(() => {
    const open = hasApp ? (url: string) => openInApp.current?.(url) : undefined
    return {
      // Around the whole link, so its children stay plain (ChatLink reads their text) and every kind is covered.
      a: ({ href, children }) => <InsideLink.Provider value={true}>{markdownLink(href, children, open)}</InsideLink.Provider>,
      pre: ({ children }) => {
        const fence = fencedCode(children)
        return fence ? <FencedCode {...fence} /> : <pre>{children}</pre>
      },
      ...(!images && {
        img: ({ src, alt }) => <ImageLink href={typeof src === 'string' ? src : undefined} alt={alt} onOpenInApp={open} />
      })
    }
  }, [hasApp, images])
  return (
    <div className={cn('chat-prose min-w-0', className)}>
      <Markdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={html ? RAW_HTML_PLUGINS : undefined} urlTransform={urlTransform} components={components}>
        {text}
      </Markdown>
    </div>
  )
})

/** A link of the text: a settings chip, an app's preview chip, else a web `ChatLink`. */
function markdownLink(href: string | undefined, children: ReactNode, open?: (url: string) => void) {
  const link = parseSettingsLink(href)
  if (link) return <SettingsLinkChip link={link}>{children}</SettingsLinkChip>
  const preview = parsePreviewTabLink(href)
  if (preview) return <PreviewLink {...preview}>{children}</PreviewLink>
  return (
    <ChatLink href={href} author="agent" onOpenInApp={open}>
      {children}
    </ChatLink>
  )
}

/** An image not shown: a link to it (its alt text, else its address), or only its words inside another link. */
function ImageLink({ href, alt, onOpenInApp }: { href?: string; alt?: string; onOpenInApp?: (url: string) => void }) {
  const label = (
    <>
      <ImageIcon aria-hidden className="mr-1 inline size-3.5 align-text-bottom" />
      {alt || href}
    </>
  )
  if (useContext(InsideLink)) return label
  return (
    <ChatLink href={href} author="agent" onOpenInApp={onOpenInApp}>
      {label}
    </ChatLink>
  )
}

/** A `renshi://preview/…` link: the apps' chip in a session (SessionView gives it), else its words. */
function PreviewLink({ children, ...link }: { artifactId: string; tab: 'notifications'; children: ReactNode }) {
  const Chip = useArtifactReveal()?.PreviewLinkChip
  return Chip ? <Chip {...link}>{children}</Chip> : <>{children}</>
}

/** The text and language of a fenced block (`pre > code.language-x`). */
function fencedCode(children: ReactNode): { code: string; language: string } | null {
  const child = Children.toArray(children)[0]
  if (!isValidElement<{ className?: string; children?: ReactNode }>(child)) return null
  const raw = child.props.children
  const code = typeof raw === 'string' ? raw : Array.isArray(raw) && raw.every((c) => typeof c === 'string') ? raw.join('') : null
  if (code === null) return null
  const language = /language-([\w-]+)/.exec(child.props.className ?? '')?.[1] ?? ''
  return { code, language }
}

function FencedCode({ code, language }: { code: string; language: string }) {
  const lines = useHighlightedCode(code, language || 'text')
  return (
    <CodeBlock size="sm" className="my-3 bg-card">
      <CodeBlockHeader data-quote-skip>
        <CodeBlockTitle className="text-muted-foreground">{language || 'code'}</CodeBlockTitle>
      </CodeBlockHeader>
      <CodeBlockActions>
        <CodeBlockCopyButton value={code} />
      </CodeBlockActions>
      <CodeBlockContent className="max-h-96 text-xs/5">
        {lines.map((line, i) => (
          <CodeBlockLine key={i}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  )
}
