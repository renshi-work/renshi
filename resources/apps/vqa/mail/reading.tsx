import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button, cn, toast } from '@renshi/ui'
import { openUrl, saveFile, useData } from '@renshi/app'
import { ImageIcon, MoreHorizontalIcon } from 'lucide-react'
import { useReads } from './agent/tools'
import { mail } from './calls'
import { useCompose } from './compose/compose'
import { ProblemAlert } from './parts'
import { cleanCss, isDesigned, linkParts, sanitize, splitQuotedText } from './safe-html'
import type { MessageBody, Person } from './types'

/**
 * A message's body, written by a stranger. HTML is parsed inert (DOMParser), made safe (`safe-html.ts`) and shown in a
 * shadow root inside a box with CSS containment that clips what overflows: the email's styles stay in it, its
 * `position: fixed` too. Remote pictures wait for "Show images" (or the settings, or "Always from ‹sender›"). Links open
 * in the browser (`openUrl`) or start a message (mailto), never in the frame. Text-only mail is text with its links.
 */

/** Where a quoted part starts in the HTML of the usual clients. */
const QUOTE_START =
  '.gmail_quote_container, .gmail_quote, blockquote[type="cite"], #divRplyFwdMsg, #appendonsend, .moz-cite-prefix, .yahoo_quoted, #mail-editor-reference-message-container, .protonmail_quote'

/** The shadow root's own rules: the box, and what an email's HTML expects of a page. */
const BASE_CSS = `
:host { display: block; contain: content; overflow-x: auto; overflow-y: hidden; }
.mail-body { overflow-wrap: anywhere; }
.mail-body.designed { background: #ffffff; color: #1f2933; color-scheme: light; padding: 16px; }
.mail-body:not(.designed) a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
.mail-body img { max-width: 100%; }
.mail-body img[data-blocked] { background: #eef1f4; color: #5b6570; font: 12px/16px system-ui, sans-serif; }
.mail-body pre { white-space: pre-wrap; }
.mail-body > :first-child { margin-top: 0; }
.mail-body > :last-child { margin-bottom: 0; }
.mail-body blockquote:not([style]) { margin: 0; padding-left: 12px; border-left: 2px solid var(--border, rgba(128,128,128,.4)); color: var(--muted-foreground, inherit); }
`

interface Prepared {
  main: HTMLElement
  quoted?: HTMLElement
  styles: string[]
  blocked: number
  designed: boolean
  /** The `<body>`'s own look (its colour, background), kept on the box. */
  bodyStyle: string
}

/** Moves the quoted tail (the first quote marker and everything after it) out of `body`, unless nothing would remain. */
function takeQuoted(body: HTMLElement): HTMLElement | undefined {
  let start = body.querySelector(QUOTE_START)
  if (!start) return undefined
  // Outlook's rule before its "From:" block belongs to the quote.
  if (start.id === 'divRplyFwdMsg' && start.previousElementSibling?.tagName === 'HR') start = start.previousElementSibling
  const taken: ChildNode[] = []
  let node: ChildNode = start
  taken.push(node)
  for (;;) {
    for (let s = node.nextSibling; s; s = s.nextSibling) taken.push(s)
    const parent = node.parentNode
    if (!parent || parent === body) break
    node = parent as unknown as ChildNode
  }
  const letters = (text: string | null) => (text ?? '').replace(/\s/g, '').length
  if (letters(body.textContent) - taken.reduce((n, t) => n + letters(t.textContent), 0) <= 0) return undefined
  const quoted = body.ownerDocument.createElement('div')
  quoted.append(...taken)
  return quoted
}

function prepare(html: string, show: boolean): Prepared {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const { styles, blocked } = sanitize(doc.documentElement, show)
  const body = doc.body
  // `bgcolor` and `text` are the sender's words too: cleaned as any style.
  const bodyStyle = cleanCss(
    [body.getAttribute('bgcolor') && `background-color: ${body.getAttribute('bgcolor')}`, body.getAttribute('text') && `color: ${body.getAttribute('text')}`, body.getAttribute('style')]
      .filter(Boolean)
      .join('; '),
    show
  ).css
  const quoted = takeQuoted(body)
  return { main: body, quoted, styles, blocked, designed: isDesigned(html), bodyStyle }
}

/** One part of the HTML in its own shadow root. */
function ShadowBox({ content, prepared, className }: { content: HTMLElement; prepared: Prepared; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const compose = useCompose()
  const newMessage = useRef(compose.newMessage)
  newMessage.current = compose.newMessage
  useEffect(() => {
    const host = ref.current
    if (!host) return
    const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = `${BASE_CSS}\n${prepared.styles.join('\n')}`
    const box = document.createElement('div')
    box.className = prepared.designed ? 'mail-body designed' : 'mail-body'
    if (prepared.bodyStyle) box.setAttribute('style', prepared.bodyStyle)
    // Only now in the page: its pictures load (those left, `data:` or shown).
    const imported = document.importNode(content, true)
    box.append(...Array.from(imported.childNodes))
    root.replaceChildren(style, box)
  }, [content, prepared])
  useEffect(() => {
    const root = ref.current?.shadowRoot
    if (!root) return
    const onClick = (e: Event) => {
      const link = (e.target as Element | null)?.closest?.('a, area')
      if (!link) return
      // Never followed in the frame.
      e.preventDefault()
      if (e.type !== 'click') return
      const href = link.getAttribute('href') ?? ''
      if (href.startsWith('#')) {
        const id = decodeURIComponent(href.slice(1))
        if (id) (root.getElementById(id) ?? root.querySelector(`[name="${CSS.escape(id)}"]`))?.scrollIntoView({ block: 'start' })
      } else if (/^mailto:/i.test(href)) newMessage.current({ to: mailtoPeople(href) })
      else if (/^https?:/i.test(href)) openUrl(href)
    }
    root.addEventListener('click', onClick)
    root.addEventListener('auxclick', onClick)
    return () => {
      root.removeEventListener('click', onClick)
      root.removeEventListener('auxclick', onClick)
    }
  }, [])
  // Contained here, not only by its own :host rule: the page's style wins over the message's.
  return <div ref={ref} style={{ contain: 'content' }} className={cn('overflow-x-auto overflow-y-hidden', prepared.designed && 'rounded-lg border', className)} />
}

/** The people of a mailto: link. */
function mailtoPeople(href: string): Person[] {
  const [path] = href.replace(/^mailto:/i, '').split('?')
  return decodeURIComponent(path)
    .split(',')
    .map((a) => a.trim())
    .filter((a) => a.includes('@'))
    .map((address) => ({ address }))
}

/** "…": the quoted part behind it. */
function QuoteToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <Button size="xs" variant={open ? 'secondary' : 'outline'} className="self-start" aria-expanded={open} aria-label={open ? 'Hide quoted text' : 'Show quoted text'} onClick={onToggle}>
      <MoreHorizontalIcon />
    </Button>
  )
}

/** Text with its links pressable. */
function LinkedText({ text }: { text: string }) {
  const compose = useCompose()
  return (
    <>
      {linkParts(text).map((part, i) =>
        part.href ? (
          <a
            key={i}
            href={part.href}
            className="underline underline-offset-2"
            onClick={(e) => {
              e.preventDefault()
              if (part.href!.startsWith('mailto:')) compose.newMessage({ to: mailtoPeople(part.href!) })
              else openUrl(part.href!)
            }}
          >
            {part.text}
          </a>
        ) : (
          part.text
        )
      )}
    </>
  )
}

function TextBody({ text }: { text: string }) {
  const [quoteOpen, setQuoteOpen] = useState(false)
  const split = useMemo(() => splitQuotedText(text.trim()), [text])
  return (
    <div className="flex flex-col gap-3 text-sm/relaxed break-words">
      <div className="whitespace-pre-wrap">
        <LinkedText text={split.text} />
      </div>
      {split.quoted && (
        <>
          <QuoteToggle open={quoteOpen} onToggle={() => setQuoteOpen(!quoteOpen)} />
          {quoteOpen && (
            <div className="border-l-2 pl-3 whitespace-pre-wrap text-muted-foreground">
              <LinkedText text={split.quoted} />
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** The body of an open message, with "Remote images are not loaded" over it when something waits. */
export function BodyView({ id, body, sender }: { id: number; body: MessageBody; sender: string }) {
  const reads = useReads()
  const prefs = useData(() => reads.prefs(), [])
  const [shown, setShown] = useState(false)
  const [quoteOpen, setQuoteOpen] = useState(false)
  const from = sender.toLowerCase()
  const always = prefs.data?.images === 'always' || !!prefs.data?.imagesFrom.some((a) => a.toLowerCase() === from)
  const show = shown || always
  const prepared = useMemo(() => (body.html && !body.unreadable ? prepare(body.html, show) : undefined), [body.html, body.unreadable, show])

  if (body.unreadable) {
    return (
      <ProblemAlert
        title="This message cannot be shown"
        description="Its text is in an encoding Mail does not know."
        action={
          <Button size="sm" variant="outline" onClick={() => void download(id)}>
            Download message
          </Button>
        }
      />
    )
  }

  let content: ReactNode
  if (prepared) {
    content = (
      <div className="flex flex-col gap-3 text-sm/relaxed">
        <ShadowBox content={prepared.main} prepared={prepared} />
        {prepared.quoted && (
          <>
            <QuoteToggle open={quoteOpen} onToggle={() => setQuoteOpen(!quoteOpen)} />
            {quoteOpen && <ShadowBox content={prepared.quoted} prepared={prepared} />}
          </>
        )}
      </div>
    )
  } else content = <TextBody text={body.text ?? ''} />

  return (
    <>
      {prepared && prepared.blocked > 0 && !show && (
        <div className="flex min-h-7 flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <ImageIcon className="size-3.5 shrink-0" />
          <span className="flex-1">Remote images are not loaded</span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              const was = prefs.data?.imagesFrom ?? []
              void mail.setPrefs({ imagesFrom: [...was.filter((a) => a.toLowerCase() !== from), sender] }).catch((err: unknown) => toast.error(String(err)))
            }}
          >
            Always from {sender}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setShown(true)}>
            Show images
          </Button>
        </div>
      )}
      {content}
    </>
  )
}

/** "Download message": its source, saved where the user picks. */
export async function download(id: number) {
  try {
    await saveFile(mail.messageSource(id))
  } catch (err) {
    toast.error('Could not save the message', { description: err instanceof Error ? err.message : String(err) })
  }
}
