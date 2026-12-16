import { Children, isValidElement, memo, useLayoutEffect, useMemo, useRef, type ComponentType, type ReactNode } from 'react'
import { ImageIcon } from 'lucide-react'
import type { Components, ExtraProps } from 'react-markdown'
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
import { routineOfLink } from '../../../features/routines/shared'
import { useArtifactReveal } from '@/lib/artifact-reveal'
import { SettingsLinkChip } from '@/settings/SettingsLinkChip'
import { useHighlightedCode } from '@/hooks/use-highlighted-code'
import { cn } from '@/lib/utils'

const REMARK_PLUGINS = [remarkGfm]
// The default drops unknown protocols, settings, preview and routine links included.
const urlTransform = (url: string) => (isSettingsLink(url) || parsePreviewTabLink(url) || routineOfLink(url) ? url : defaultUrlTransform(url))

/** What draws a `renshi://routine/…` link (features/routines' `RoutineLinkCard`). */
export type RoutineLinkComponent = ComponentType<{ id: string; look?: 'card' | 'row' | 'chip'; children: ReactNode }>

/**
 * Assistant markdown. Web links are `ChatLink`s (written by the agent: only sites the user gave get
 * their icon, see `useFavicon`; the installed app that knows it, else the default browser on click, Renshi's browser on
 * ⌘/Ctrl-click when `onOpenInApp` is given); `renshi://settings/…` links are settings chips, `renshi://preview/…` ones open
 * an app being built's tab. `renshi://routine/…` ones are `RoutineLink`s where one is given (a chat: an app's page, which
 * shares this component, has no routines), else their words: a card alone in a paragraph or list item, one block of rows
 * when a list holds nothing else, a chip inside a sentence. An image is a link to it
 * (its alt text, else its address) unless `images`: an agent's answer must not fetch a URL a prompt injection wrote
 * (the address can carry the user's data). Apps and the Marketplace's READMEs, written by the app's author, pass it.
 * Memoized: react-markdown parses on every render, so it renders again only when its props change.
 */
export const MarkdownContent = memo(function MarkdownContent({
  text,
  onOpenInApp,
  className,
  images = false,
  RoutineLink
}: {
  text: string
  onOpenInApp?: (href: string) => void
  className?: string
  /** Show images (`<img>`, fetched at once). Only for text the user or an app's author wrote, never an agent's. */
  images?: boolean
  RoutineLink?: RoutineLinkComponent
}) {
  // The components stay the same across renders: a new `a` each time would remount every link,
  // closing a settings chip's dialog (or a link's card) as soon as anything re-renders the chat.
  const openInApp = useRef(onOpenInApp)
  useLayoutEffect(() => {
    openInApp.current = onOpenInApp
  })
  // Whether there is a browser decides the card's rows, so that one is read on render.
  const hasApp = !!onOpenInApp
  const components = useMemo<Components>(() => {
    const open = hasApp ? (url: string) => openInApp.current?.(url) : undefined
    return {
      a: ({ href, children }) => {
        const link = parseSettingsLink(href)
        if (link) return <SettingsLinkChip link={link}>{children}</SettingsLinkChip>
        const preview = parsePreviewTabLink(href)
        if (preview) return <PreviewLink {...preview}>{children}</PreviewLink>
        const routine = routineOfLink(href)
        if (routine) return RoutineLink ? <RoutineLink id={routine} look="chip">{children}</RoutineLink> : <>{children}</>
        return (
          <ChatLink href={href} author="agent" onOpenInApp={open}>
            {children}
          </ChatLink>
        )
      },
      pre: ({ children }) => {
        const fence = fencedCode(children)
        return fence ? <FencedCode {...fence} /> : <pre>{children}</pre>
      },
      ...(RoutineLink && {
        p: ({ node, children }) => routineBlock(node, RoutineLink) ?? <p>{children}</p>,
        ul: ({ node, children, ...props }) => routineBlock(node, RoutineLink) ?? <ul {...props}>{children}</ul>,
        ol: ({ node, children, ...props }) => routineBlock(node, RoutineLink) ?? <ol {...props}>{children}</ol>,
        li: ({ node, children, ...props }) => <li {...props}>{routineBlock(node, RoutineLink) ?? children}</li>
      }),
      ...(!images && {
        img: ({ src, alt }) => {
          const href = typeof src === 'string' ? src : undefined
          return (
            <ChatLink href={href} author="agent" onOpenInApp={open}>
              <ImageIcon aria-hidden className="mr-1 inline size-3.5 align-text-bottom" />
              {alt || href}
            </ChatLink>
          )
        }
      })
    }
  }, [hasApp, images, RoutineLink])
  return (
    <div className={cn('chat-prose min-w-0', className)}>
      <Markdown remarkPlugins={REMARK_PLUGINS} urlTransform={urlTransform} components={components}>
        {text}
      </Markdown>
    </div>
  )
})

type MarkdownNode = NonNullable<ExtraProps['node']>

/** The routines a block's links name when it holds nothing else (blank text, emphasis and nested blocks aside); null for any other block. */
function onlyRoutines(node: MarkdownNode): { id: string; words: string }[] | null {
  const found: { id: string; words: string }[] = []
  for (const child of node.children) {
    if (child.type === 'text' && !child.value.trim()) continue
    if (child.type !== 'element') return null
    const { href } = child.properties
    const id = child.tagName === 'a' ? routineOfLink(typeof href === 'string' ? href : undefined) : null
    if (id) found.push({ id, words: wordsOf(child) })
    else if (child.tagName !== 'br') {
      const inside = ['p', 'li', 'strong', 'em'].includes(child.tagName) ? onlyRoutines(child) : null
      if (!inside) return null
      found.push(...inside)
    }
  }
  return found.length ? found : null
}

const wordsOf = (node: MarkdownNode): string =>
  node.children.map((child) => (child.type === 'text' ? child.value : child.type === 'element' ? wordsOf(child) : '')).join('')

/** A block that only names routines: the card of one, the rows of several; null for any other block. */
function routineBlock(node: MarkdownNode | undefined, RoutineLink: RoutineLinkComponent): ReactNode {
  const routines = node && onlyRoutines(node)
  if (!routines) return null
  const [{ id, words }] = routines
  if (routines.length === 1) return <RoutineLink id={id}>{words}</RoutineLink>
  return (
    <div className="my-2.5 divide-y overflow-hidden rounded-xl border">
      {routines.map((routine, i) => (
        <RoutineLink key={i} id={routine.id} look="row">
          {routine.words}
        </RoutineLink>
      ))}
    </div>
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
