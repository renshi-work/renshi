import { createElement, Fragment, useMemo, type ReactNode } from 'react'
import { cn, MarkdownContent, Skeleton } from '@renshi/ui'
import { openUrl, useQuery } from '@renshi/app'
import { picture } from './data'
import { markdownParts } from './markdown'
import type { RichText } from './types'

/**
 * Azure DevOps' rich text (a description, repro steps, acceptance criteria, a comment) drawn as it is, read only. HTML
 * never goes in as HTML: it is parsed, and only known tags become React elements; scripts, styles, frames, forms, event
 * attributes and other addresses than http(s) and mailto are left out. Pictures are Azure DevOps' attachments, fetched
 * signed in (`picture`); any other is named, not shown. Mentions (`data-vss-mention`) are drawn as names. A field
 * written in Markdown (`markdown.ts`) is drawn by `MarkdownContent`, its pictures between its parts.
 */

const BLOCKS: Record<string, string> = {
  p: 'my-1.5 first:mt-0 last:mb-0',
  div: '',
  blockquote: 'my-2 border-l-2 pl-3 text-muted-foreground',
  ul: 'my-1.5 list-disc pl-5',
  ol: 'my-1.5 list-decimal pl-5',
  li: 'my-0.5',
  pre: 'my-2 overflow-x-auto rounded-md bg-muted p-2.5 font-mono whitespace-pre',
  h1: 'mt-3 mb-1.5 font-semibold first:mt-0',
  h2: 'mt-3 mb-1.5 font-semibold first:mt-0',
  h3: 'mt-3 mb-1 text-sm font-semibold first:mt-0',
  h4: 'mt-2 mb-1 text-sm font-semibold first:mt-0',
  h5: 'mt-2 mb-1 text-sm font-medium first:mt-0',
  h6: 'mt-2 mb-1 text-sm font-medium first:mt-0',
  hr: 'my-3 border-border',
  table: 'my-2 w-full border-collapse',
  thead: '',
  tbody: '',
  tr: 'border-b',
  th: 'px-2 py-1 text-left font-medium',
  td: 'px-2 py-1 align-top'
}
const INLINE: Record<string, string> = {
  b: 'font-semibold',
  strong: 'font-semibold',
  i: 'italic',
  em: 'italic',
  u: 'underline',
  s: 'line-through',
  del: 'line-through',
  strike: 'line-through',
  code: 'rounded bg-muted px-1 py-px font-mono',
  span: '',
  font: '',
  small: '',
  sub: '',
  sup: '',
  mark: 'rounded-sm bg-warning/25 px-0.5'
}
/** Dropped with everything in them. */
const GONE = new Set(['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'select', 'textarea', 'svg', 'math', 'template', 'noscript', 'head', 'title', 'meta', 'link'])

/** A link's address when it is one to follow: relative ones are Azure DevOps' own. */
function safeHref(href: string | null, site: string | undefined): string | undefined {
  if (!href) return undefined
  try {
    const url = new URL(href, site ?? 'https://invalid.invalid')
    if (url.hostname === 'invalid.invalid') return undefined
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : undefined
  } catch {
    return undefined
  }
}

function toReact(node: Node, site: string | undefined, key: number): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent
  if (node.nodeType !== Node.ELEMENT_NODE) return null
  const el = node as Element
  const tag = el.tagName.toLowerCase()
  if (GONE.has(tag)) return null
  const children = () => [...el.childNodes].map((c, i) => toReact(c, site, i))
  if (tag === 'br') return <br key={key} />
  if (tag === 'img') return <Picture key={key} src={el.getAttribute('src') ?? ''} alt={el.getAttribute('alt')?.trim() ?? ''} />
  if (tag === 'a') {
    // A mention: Azure DevOps marks the person's id on the link.
    if (el.hasAttribute('data-vss-mention'))
      return (
        <span key={key} className="font-medium text-primary">
          {el.textContent}
        </span>
      )
    const href = safeHref(el.getAttribute('href'), site)
    if (!href) return <Fragment key={key}>{children()}</Fragment>
    return (
      <a
        key={key}
        href={href}
        className="text-primary underline-offset-2 hover:underline"
        onClick={(e) => {
          e.preventDefault()
          openUrl(href)
        }}
      >
        {children()}
      </a>
    )
  }
  if (tag in BLOCKS || tag in INLINE) {
    if (tag === 'hr') return <hr key={key} className={BLOCKS.hr} />
    if (tag === 'table')
      return (
        <div key={key} className="overflow-x-auto">
          {createElement('table', { className: BLOCKS.table }, children())}
        </div>
      )
    return createElement(tag === 'font' ? 'span' : tag, { key, className: (BLOCKS[tag] ?? INLINE[tag]) || undefined }, children())
  }
  // Anything else (section, article, a widget's markup): its content only.
  return <Fragment key={key}>{children()}</Fragment>
}

/** A picture of the text: Azure DevOps' own are fetched signed in, others only named. */
function Picture({ src, alt }: { src: string; alt: string }) {
  const shown = useQuery(() => picture(src), [src], { key: 'picture', fresh: 30 * 60_000 })
  if (shown.data) return <img src={shown.data} alt={alt} className="my-1.5 max-h-96 max-w-full rounded-md border" />
  if (shown.loading) return <Skeleton className="my-1.5 h-24 w-40" />
  return <span className="rounded-sm bg-muted px-1 text-muted-foreground">{alt ? `Picture: ${alt}` : 'Picture'}</span>
}

/** `html` as React elements. */
export function Html({ html, className }: { html: string; className?: string }) {
  const nodes = useMemo(() => {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    return [...doc.body.childNodes].map((n, i) => toReact(n, 'https://dev.azure.com', i))
  }, [html])
  return <div className={cn('min-w-0 text-sm leading-relaxed wrap-break-word', className)}>{nodes}</div>
}

/** A rich text field, HTML or Markdown. */
export function Rich({ text, className }: { text: RichText; className?: string }) {
  return 'html' in text ? <Html html={text.html} className={className} /> : <Markdown markdown={text.markdown} className={className} />
}

/** Markdown with Azure DevOps' pictures between its parts, fetched signed in as in HTML. */
function Markdown({ markdown, className }: { markdown: string; className?: string }) {
  const parts = useMemo(() => markdownParts(markdown), [markdown])
  return (
    <div className={cn('min-w-0 text-sm leading-relaxed wrap-break-word', className)}>
      {parts.map((part, i) => ('picture' in part ? <Picture key={i} src={part.picture} alt={part.alt} /> : <MarkdownContent key={i} text={part.markdown} />))}
    </div>
  )
}
