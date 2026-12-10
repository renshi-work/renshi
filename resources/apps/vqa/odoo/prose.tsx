import { createElement, Fragment, useMemo, type ReactNode } from 'react'
import { cn } from '@renshi/ui'
import { openUrl } from '@renshi/app'

/**
 * Odoo's rich text (a task's description, a comment, a to-do's note) drawn as it is, read only. It never goes in as
 * HTML: it is parsed, and only known tags become React elements; scripts, styles, frames, forms, event attributes and
 * other addresses than http(s) and mailto are left out. Pictures are named, not shown (Odoo serves them to a signed-in
 * browser only). Mentions (`o_mail_redirect` links) are drawn as names.
 */

const BLOCKS: Record<string, string> = {
  p: 'my-1.5 first:mt-0 last:mb-0',
  div: '',
  blockquote: 'my-2 border-l-2 pl-3 text-muted-foreground',
  ul: 'my-1.5 list-disc pl-5',
  ol: 'my-1.5 list-decimal pl-5',
  li: 'my-0.5',
  pre: 'my-2 overflow-x-auto rounded-md bg-muted p-2.5 font-mono text-xs whitespace-pre',
  h1: 'mt-3 mb-1.5 text-base font-semibold first:mt-0',
  h2: 'mt-3 mb-1.5 text-base font-semibold first:mt-0',
  h3: 'mt-3 mb-1 text-sm font-semibold first:mt-0',
  h4: 'mt-2 mb-1 text-sm font-semibold first:mt-0',
  h5: 'mt-2 mb-1 text-sm font-medium first:mt-0',
  h6: 'mt-2 mb-1 text-sm font-medium first:mt-0',
  hr: 'my-3 border-border',
  table: 'my-2 w-full border-collapse text-xs',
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
  code: 'rounded bg-muted px-1 py-px font-mono text-xs',
  span: '',
  font: '',
  small: 'text-xs',
  sub: '',
  sup: '',
  mark: 'rounded-sm bg-warning/25 px-0.5'
}
/** Dropped with everything in them. */
const GONE = new Set(['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'select', 'textarea', 'svg', 'math', 'template', 'noscript', 'head', 'title', 'meta', 'link'])

/** A link's address when it is one to follow: relative ones are the Odoo's own. */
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
  if (tag === 'img') {
    const alt = el.getAttribute('alt')?.trim()
    return (
      <span key={key} className="rounded-sm bg-muted px-1 text-xs text-muted-foreground">
        {alt ? `Picture: ${alt}` : 'Picture'}
      </span>
    )
  }
  if (tag === 'a') {
    // A mention: Odoo links the person's contact.
    if (el.classList.contains('o_mail_redirect') || el.getAttribute('data-oe-model') === 'res.partner' || el.getAttribute('data-oe-model') === 'res.users')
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

/** `html` as React elements; `site` turns Odoo's relative links into whole ones. */
export function Prose({ html, site, className }: { html: string; site?: string; className?: string }) {
  const nodes = useMemo(() => {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    return [...doc.body.childNodes].map((n, i) => toReact(n, site, i))
  }, [html, site])
  return <div className={cn('min-w-0 text-sm leading-relaxed wrap-break-word', className)}>{nodes}</div>
}

/** The Odoo's address, from a task's Open in Odoo link. */
export const siteOf = (url: string) => url.replace(/\/mail\/view.*$/, '')
