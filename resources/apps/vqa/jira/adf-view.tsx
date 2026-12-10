import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import {
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  MarkdownContent,
  Skeleton,
  toast
} from '@renshi/ui'
import { openUrl, useQuery } from '@renshi/app'
import { ExternalLinkIcon, FileIcon, ImageOffIcon, InfoIcon, SquareCheckIcon, SquareIcon } from 'lucide-react'
import { picture } from './data'
import { ticketPath } from './items'
import { useApp } from './shared'
import type { Adf, Attachment } from './types'

/**
 * Atlassian's document format, drawn with Renshi's typography. It is written by others: nothing of it becomes HTML or an
 * address we fetch, its links only open (http, https, mailto), and what cannot be drawn says so and opens in Jira.
 */

interface Around {
  /** The ticket in Jira: the way out. */
  url: string
  /** A document's pictures are its ticket's attachments. */
  attachments: Attachment[]
}
const AroundContext = createContext<Around>({ url: '', attachments: [] })

export function AdfView({ doc, url, attachments, className }: Around & { doc: Adf; className?: string }) {
  const around = useMemo(() => ({ url, attachments }), [url, attachments])
  return (
    <AroundContext.Provider value={around}>
      <div className={cn('chat-prose min-w-0 wrap-break-word', className)}>
        <Nodes of={doc.type === 'doc' ? doc.content : [doc]} />
      </div>
    </AroundContext.Provider>
  )
}

const LISTS = ['bulletList', 'orderedList', 'taskList']

/** Acceptance criteria: each list of the document as numbered rows, anything between them as text. */
export function CriteriaView({ doc, ...around }: Around & { doc: Adf }) {
  return (
    <div className="flex flex-col gap-2">
      {(doc.content ?? []).map((block, i) =>
        LISTS.includes(block.type) ? (
          <ol key={i} className="flex flex-col divide-y rounded-lg border bg-card">
            {(block.content ?? []).map((item, n) => (
              <li key={n} className="flex items-baseline gap-2.5 px-3 py-2">
                <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">{n + 1}</span>
                <AdfView doc={{ type: 'doc', content: LISTS.includes(item.type) ? [item] : asBlocks(item) }} {...around} className="flex-1" />
              </li>
            ))}
          </ol>
        ) : (
          <AdfView key={i} doc={block} {...around} />
        )
      )}
    </div>
  )
}
/** A task holds its words directly, a list's item holds paragraphs. */
const asBlocks = (item: Adf): Adf[] => (item.type === 'taskItem' ? [{ type: 'paragraph', content: item.content }] : (item.content ?? []))

const Nodes = ({ of }: { of: Adf[] | undefined }) => of?.map((node, i) => <Node key={i} node={node} />)

const PANELS: Record<string, string> = {
  info: 'text-info',
  note: 'text-merged',
  tip: 'text-success',
  success: 'text-success',
  warning: 'text-warning',
  error: 'text-destructive'
}
const STATUSES = { green: 'success', yellow: 'warning', red: 'destructive', blue: 'info', purple: 'info' } as const

function Node({ node }: { node: Adf }): ReactNode {
  const { type, attrs = {}, content } = node
  const children = <Nodes of={content} />
  switch (type) {
    case 'text':
      return <Text node={node} />
    case 'paragraph':
      // Jira's editor leaves empty ones behind.
      return content?.length ? <p>{children}</p> : null
    case 'hardBreak':
      return <br />
    case 'heading': {
      const Heading = (['h1', 'h2', 'h3', 'h4'] as const)[Math.min(Math.max(Number(attrs.level) || 1, 1), 4) - 1]
      return <Heading>{children}</Heading>
    }
    case 'bulletList':
      return <ul>{children}</ul>
    case 'orderedList':
      return <ol start={Number(attrs.order) || 1}>{children}</ol>
    case 'listItem':
      return <li>{children}</li>
    case 'taskList':
    case 'decisionList':
      return <ul className="contains-task-list">{children}</ul>
    case 'taskItem':
    case 'decisionItem': {
      const Box = attrs.state === 'DONE' || attrs.state === 'DECIDED' ? SquareCheckIcon : SquareIcon
      return (
        <li className="flex items-start gap-2">
          <Box className="mt-1 size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">{children}</span>
        </li>
      )
    }
    case 'blockquote':
      return <blockquote>{children}</blockquote>
    case 'rule':
      return <hr />
    case 'codeBlock':
      return <Code code={(content ?? []).map((t) => t.text ?? '').join('')} language={String(attrs.language ?? '')} />
    case 'panel':
      return (
        <div className="my-2.5 flex gap-2.5 rounded-lg border bg-card px-3 py-2">
          <InfoIcon className={cn('mt-1 size-4 shrink-0', PANELS[attrs.panelType] ?? 'text-muted-foreground')} />
          <div className="chat-prose min-w-0 flex-1">{children}</div>
        </div>
      )
    case 'expand':
    case 'nestedExpand':
      return (
        <details className="my-2.5 rounded-lg border px-3 py-2">
          <summary className="cursor-default font-medium">{attrs.title || 'More'}</summary>
          <div className="chat-prose mt-2 min-w-0">{children}</div>
        </details>
      )
    case 'table':
      return (
        <table>
          <tbody>{children}</tbody>
        </table>
      )
    case 'tableRow':
      return <tr>{children}</tr>
    case 'tableHeader':
    case 'tableCell': {
      const Cell = type === 'tableHeader' ? 'th' : 'td'
      return (
        <Cell colSpan={attrs.colspan} rowSpan={attrs.rowspan} className="*:first:mt-0 *:last:mb-0">
          {children}
        </Cell>
      )
    }
    case 'layoutSection':
      return <div className="my-2.5 flex flex-wrap gap-4">{children}</div>
    case 'layoutColumn':
      return <div className="chat-prose min-w-56 flex-1">{children}</div>
    case 'mention':
      return <Mention id={attrs.id} text={attrs.text} />
    case 'emoji':
      return attrs.text || attrs.shortName
    case 'status':
      return (
        <Badge variant={STATUSES[attrs.color as keyof typeof STATUSES] ?? 'secondary'} className="align-middle">
          {attrs.text}
        </Badge>
      )
    case 'date': {
      const day = new Date(Number(attrs.timestamp))
      // Jira keeps a day as its midnight in UTC.
      return Number.isNaN(day.getTime()) ? null : day.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' })
    }
    case 'inlineCard':
      return <Card url={attrs.url} data={attrs.data} />
    case 'blockCard':
    case 'embedCard':
      return (
        <p>
          <Card url={attrs.url} data={attrs.data} />
        </p>
      )
    case 'mediaSingle':
      return <div className="my-2.5 flex flex-col items-start gap-1">{children}</div>
    case 'mediaGroup':
      return <div className="my-2.5 flex flex-wrap gap-2">{children}</div>
    case 'caption':
      return <span className="text-xs text-muted-foreground">{children}</span>
    case 'media':
    case 'mediaInline':
      return <Media attrs={attrs} />
    case 'extension':
    case 'inlineExtension':
      return <CannotDraw>{extensionName(attrs)}</CannotDraw>
    default:
      // Wrappers we do not know still show what they hold.
      return content?.length ? children : <CannotDraw>Something Renshi cannot show</CannotDraw>
  }
}

const extensionName = (attrs: Record<string, any>) => {
  const name = attrs.parameters?.extensionTitle ?? attrs.parameters?.macroMetadata?.title ?? attrs.extensionKey
  return typeof name === 'string' ? `“${name}” is embedded here` : 'Something is embedded here'
}

/** What cannot be drawn: a small note, with the way out. */
function CannotDraw({ children }: { children: ReactNode }) {
  const { url } = useContext(AroundContext)
  return (
    <button
      type="button"
      className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-dashed px-2 py-0.5 text-left text-xs text-muted-foreground hover:text-foreground"
      onClick={() => openUrl(url)}
    >
      <ExternalLinkIcon className="size-3 shrink-0" />
      <span className="truncate">{children} · Open in Jira</span>
    </button>
  )
}

/** Code with Renshi's own block: its colours, its copy button. */
function Code({ code, language }: { code: string; language: string }) {
  // Longer than any fence the code itself holds, so it cannot end the block.
  const fence = '`'.repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map((m) => m[0].length + 1)))
  return <MarkdownContent text={`${fence}${language.replace(/[^\w-]/g, '')}\n${code}\n${fence}`} />
}

const MARKS: Record<string, 'strong' | 'em' | 's' | 'u' | 'code'> = { strong: 'strong', em: 'em', strike: 's', underline: 'u', code: 'code' }

function Text({ node }: { node: Adf }) {
  let out: ReactNode = node.text
  for (const mark of node.marks ?? []) {
    const Tag = mark.type === 'subsup' ? (mark.attrs?.type === 'sub' ? 'sub' : 'sup') : MARKS[mark.type]
    if (Tag) out = <Tag>{out}</Tag>
  }
  const link = node.marks?.find((m) => m.type === 'link')
  return link ? <Link href={link.attrs?.href}>{out}</Link> : out
}

/** A web address, as a URL; undefined for anything else (`javascript:`, `file:`…). */
function webUrl(href: unknown): URL | undefined {
  const url = typeof href === 'string' ? URL.parse(href) : null
  return url && /^https?:$/.test(url.protocol) ? url : undefined
}

/** A link: a ticket of this Jira opens here, other pages in the user's browser; an email address is copied. */
export function Link({ href, children }: { href: unknown; children: ReactNode }) {
  const { me } = useApp()
  const navigate = useNavigate()
  const url = webUrl(href)
  const email = typeof href === 'string' && /^mailto:/i.test(href) ? href.slice(7).split('?')[0] : undefined
  if (!url && !email) return children
  const key = url && url.origin === me?.site ? /^\/browse\/([A-Z][A-Z0-9_]*-\d+)$/i.exec(url.pathname)?.[1] : undefined
  return (
    <a
      href={url?.href ?? `mailto:${email}`}
      className="text-info hover:underline"
      onClick={(e) => {
        e.preventDefault()
        if (key) void navigate(ticketPath(key))
        else if (url) openUrl(url.href)
        else if (email) void navigator.clipboard.writeText(email).then(() => toast('Address copied'))
      }}
    >
      {children}
    </a>
  )
}

/** A link Jira shows as a card: the ticket's key, else the page's address. */
function Card({ url, data }: { url?: unknown; data?: any }) {
  const to = webUrl(url ?? data?.url)
  if (!to) return <CannotDraw>A link Renshi cannot show</CannotDraw>
  const name = typeof data?.name === 'string' ? data.name : /^\/browse\/([^/]+)$/.exec(to.pathname)?.[1]
  return <Link href={to.href}>{name ?? `${to.host}${to.pathname === '/' ? '' : to.pathname}`}</Link>
}

function Mention({ id, text }: { id?: string; text?: string }) {
  const { me } = useApp()
  return <span className={cn('rounded-sm bg-muted px-1', me && id === me.id && 'font-semibold')}>@{(text ?? 'someone').replace(/^@/, '')}</span>
}

function Media({ attrs }: { attrs: Record<string, any> }) {
  const { attachments } = useContext(AroundContext)
  if (attrs.type === 'external') {
    // Never fetched: it would tell its site who reads the ticket.
    const to = webUrl(attrs.url)
    return to ? <Link href={to.href}>Picture on {to.host}</Link> : <CannotDraw>A picture is here</CannotDraw>
  }
  const file = attachments.find((a) => a.id === attrs.id) ?? attachments.find((a) => a.name === attrs.alt)
  if (!file) return <CannotDraw>{attrs.alt ? `“${attrs.alt}” is here` : 'A picture is here'}</CannotDraw>
  return isPicture(file) ? <Picture file={file} className="max-h-96 max-w-full" /> : <FileChip file={file} />
}

// ---- attachments ----

export const isPicture = (file: Attachment) => /^image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml)$/.test(file.mime)

const FileChip = ({ file }: { file: Attachment }) => (
  <Button size="sm" variant="outline" className="max-w-full font-normal" onClick={() => openUrl(file.url)}>
    <FileIcon data-icon="inline-start" />
    <span className="truncate">{file.name}</span>
  </Button>
)

/** An attached picture; a click shows it whole. */
function Picture({ file, className }: { file: Attachment; className?: string }) {
  return (
    <FullPicture file={file}>
      <button type="button" aria-label={file.name} className="max-w-full cursor-zoom-in">
        <Loaded file={file} address={file.url} className={cn('rounded-lg border', className)} />
      </button>
    </FullPicture>
  )
}

const FullPicture = ({ file, children }: { file: Attachment; children: ReactNode }) => (
  <Dialog>
    <DialogTrigger asChild>{children}</DialogTrigger>
    <DialogContent className="w-max max-w-[90vw] p-10 sm:max-w-[90vw]">
      <DialogTitle className="sr-only">{file.name}</DialogTitle>
      <Loaded file={file} address={file.url} className="max-h-[80vh] max-w-full rounded-md" />
    </DialogContent>
  </Dialog>
)

function Loaded({ file, address, className }: { file: Attachment; address: string; className?: string }) {
  const { data, error } = useQuery(() => picture(address), [address])
  if (error) return <ImageOffIcon aria-label={`${file.name} could not be loaded`} className="m-4 size-5 text-muted-foreground" />
  return data ? <img src={data} alt={file.name} className={className} /> : <Skeleton className="h-full min-h-16 w-28" />
}

/** The ticket's attachments: pictures open here, other files in the browser, where the user is signed in to Jira. */
export function Attachments({ files }: { files: Attachment[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f) => {
        const tile = (
          <button
            type="button"
            title={f.name}
            className="relative flex h-20 w-28 flex-col overflow-hidden rounded-lg border bg-muted text-xs text-muted-foreground hover:text-foreground"
            onClick={isPicture(f) ? undefined : () => openUrl(f.url)}
          >
            <span className="flex min-h-0 flex-1 items-center justify-center self-stretch">
              {isPicture(f) ? <Loaded file={f} address={f.thumbnail ?? f.url} className="size-full object-cover" /> : <FileIcon className="size-5" />}
            </span>
            <span className="w-full truncate px-2 py-1 text-left">{f.name}</span>
          </button>
        )
        return isPicture(f) ? (
          <FullPicture key={f.id} file={f}>
            {tile}
          </FullPicture>
        ) : (
          <span key={f.id}>{tile}</span>
        )
      })}
    </div>
  )
}
