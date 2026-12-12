import { randomUUID } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { basename, extname } from 'node:path'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { PASTE_FILES } from './browser-tools'
import { errorMessage } from '../../../shared/core/errors'

/**
 * `browser_paste_files`: Renshi's own tool beside Playwright MCP's, for what no Playwright tool does: paste files into a
 * page the way a person pastes a screenshot into a Jira, GitHub or Linear comment. It clicks the element through the
 * chat's Playwright MCP server, then dispatches a `paste` event holding the files on what has focus, in the page's main
 * world. The user's clipboard is never touched. Its paths were checked by `browserCallArgs` (`INPUT_FILE_PARAMS`).
 */
export const PASTE_FILES_TOOL: Tool = {
  name: PASTE_FILES,
  title: 'Paste files into an element',
  description:
    'Paste files into an element, as a person pastes a screenshot into an editor (a comment box, a chat): clicks the element, then pastes the files on what has focus. If the page ignores the paste, use browser_drop on the element.',
  inputSchema: {
    type: 'object',
    properties: {
      element: { type: 'string', description: 'Human-readable element description used to obtain permission to interact with the element' },
      target: { type: 'string', description: 'Exact target element reference from the page snapshot, or a unique element selector' },
      paths: { type: 'array', items: { type: 'string' }, description: "Absolute paths to the files to paste, in the session's folder or the output folder." }
    },
    required: ['target', 'paths']
  },
  annotations: { title: 'Paste files into an element', readOnlyHint: false, destructiveHint: false, openWorldHint: true }
}

/** At most this many files in one paste. */
export const MAX_PASTED_FILES = 10
/** At most this many bytes in one paste, Playwright's own limit for an upload. */
export const MAX_PASTED_BYTES = 50 * 1024 * 1024

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.zip': 'application/zip'
}

/** The MIME type a pasted file gets, from its extension. */
export function mimeType(path: string): string {
  return MIME_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'
}

/** One file as it goes to the page. */
export interface PastedFile {
  name: string
  mimeType: string
  base64: string
}

/** The files to paste, read, or what is wrong with them. */
export function pastedFiles(paths: string[]): { files: PastedFile[] } | { error: string } {
  if (!paths.length) return { error: 'Give at least one file to paste.' }
  if (paths.length > MAX_PASTED_FILES) return { error: `Paste at most ${MAX_PASTED_FILES} files at once.` }
  let total = 0
  for (const path of paths) {
    let size: number
    try {
      const stat = statSync(path)
      if (!stat.isFile()) return { error: `${path} is not a file.` }
      size = stat.size
    } catch (err) {
      return { error: `${path} cannot be read: ${errorMessage(err)}` }
    }
    total += size
    if (total > MAX_PASTED_BYTES) return { error: `The files are more than ${MAX_PASTED_BYTES / 1024 / 1024} MB together: paste fewer or smaller ones.` }
  }
  try {
    return { files: paths.map((path) => ({ name: basename(path), mimeType: mimeType(path), base64: readFileSync(path).toString('base64') })) }
  } catch (err) {
    return { error: errorMessage(err) }
  }
}

/** What the paste did in the page: on which element and whether a handler took it, or why it could not be made. */
export type PasteOutcome = { target: string; handled: boolean } | { error: 'no-focus' | 'cross-origin' }

/**
 * Runs in the page (main world, `page.evaluate`), so it is self-contained. Follows the focus into same-origin frames
 * and open shadow roots, then dispatches a cancelable `paste` event whose `clipboardData` holds the files, built with
 * that frame's own constructors. `handled`: a handler cancelled it, as editors that take a paste do.
 */
export function pasteInPage(files: PastedFile[]): PasteOutcome {
  let doc: Document = document
  let el: Element | null = doc.activeElement
  for (;;) {
    if (el && (el.tagName === 'IFRAME' || el.tagName === 'FRAME')) {
      let inner: Document | null
      try {
        inner = (el as HTMLIFrameElement).contentDocument
      } catch {
        inner = null
      }
      if (!inner) return { error: 'cross-origin' }
      doc = inner
      el = inner.activeElement
    } else if (el?.shadowRoot?.activeElement) {
      el = el.shadowRoot.activeElement
    } else break
  }
  // A frame's editable body is an editor's text area (TinyMCE, CKEditor 4); a plain one is no focus at all.
  const editable = (el as HTMLElement | null)?.isContentEditable || doc.designMode === 'on'
  if (!el || ((el === doc.body || el === doc.documentElement) && !editable)) return { error: 'no-focus' }
  const win = (doc.defaultView ?? window) as typeof window
  const data = new win.DataTransfer()
  for (const file of files) {
    const binary = atob(file.base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    data.items.add(new win.File([bytes], file.name, { type: file.mimeType }))
  }
  const event = new win.ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true, composed: true })
  const handled = !el.dispatchEvent(event)
  const label = el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.tagName.toLowerCase()
  return { target: label, handled }
}

/** What `pasteFiles` needs from the chat's browser: its Playwright MCP server and its tabs' pages. */
export interface PasteHost {
  /** `browser_click` on the chat's Playwright MCP server. */
  click(args: { element?: string; target: string }): Promise<CallToolResult>
  /** `browser_evaluate` of this script on the chat's Playwright MCP server: it marks the page it acts on. */
  mark(script: string): Promise<CallToolResult>
  /** `pasteInPage` in the page carrying this mark (`markedPage`). */
  paste(token: string, files: PastedFile[]): Promise<PasteOutcome>
  /** `browser_snapshot` on the chat's Playwright MCP server. */
  snapshot(): Promise<CallToolResult>
}

const failure = (text: string): CallToolResult => ({ content: [{ type: 'text', text }], isError: true })

/** Where the mark lives in a page's main world: a registry symbol, so a page's own names never clash with it. */
const MARK_KEY = 'renshi.paste'

/** The `browser_evaluate` function that marks the page Playwright MCP acts on with `token`. */
export function markScript(token: string): string {
  return `() => { window[Symbol.for(${JSON.stringify(MARK_KEY)})] = ${JSON.stringify(token)} }`
}

/** Runs in a page: whether it carries `token`, the mark removed. */
function takeMark({ key, token }: { key: string; token: string }): boolean {
  const symbol = Symbol.for(key)
  const slots = window as unknown as Record<symbol, unknown>
  const marked = slots[symbol] === token
  if (marked) delete slots[symbol]
  return marked
}

/**
 * Of the pages Playwright MCP was shown, the one it marked: its current tab, where the click landed. Not an index:
 * its tab list and the strip may differ (a tab still being adopted), and the user may show another tab.
 */
export async function markedPage<P extends { evaluate: <R, A>(fn: (arg: A) => R, arg: A) => Promise<R> }>(pages: P[], token: string): Promise<P | undefined> {
  for (const page of pages) {
    if (await page.evaluate(takeMark, { key: MARK_KEY, token }).catch(() => false)) return page
  }
  return undefined
}

/** A `browser_paste_files` call (its arguments as `browserCallArgs` gave them): click, paste, then the page's snapshot. */
export async function pasteFiles(host: PasteHost, args: Record<string, unknown>): Promise<CallToolResult> {
  const { element, target, paths } = args
  if (typeof target !== 'string' || !target) return failure('Give the target element from the page snapshot.')
  if (!Array.isArray(paths) || !paths.every((p): p is string => typeof p === 'string')) return failure('Give the files to paste as paths.')
  const read = pastedFiles(paths)
  if ('error' in read) return failure(read.error)
  const name = typeof element === 'string' && element ? element : target
  const clicked = await host.click({ ...(typeof element === 'string' && { element }), target })
  if (clicked.isError) return clicked
  // The page the click went to: Playwright MCP's current one marks itself.
  const token = randomUUID()
  const marked = await host.mark(markScript(token))
  if (marked.isError) return failure(`The paste failed: could not tell which tab ${name} is in.`)
  let outcome: PasteOutcome
  try {
    outcome = await host.paste(token, read.files)
  } catch (err) {
    return failure(`The paste failed: ${errorMessage(err)}`)
  }
  if ('error' in outcome) {
    return failure(
      outcome.error === 'no-focus'
        ? `Nothing took focus after clicking ${name}: click the editor's text area, or use browser_drop on it.`
        : `The focus is in a frame from another site after clicking ${name}: use browser_drop on the element.`
    )
  }
  const count = read.files.length === 1 ? '1 file' : `${read.files.length} files`
  const line = outcome.handled
    ? `Pasted ${count} into ${outcome.target}.`
    : `The page did not take the paste on ${outcome.target}: try browser_drop on ${name}.`
  const snapshot = await host.snapshot()
  return { content: [{ type: 'text', text: line }, ...(snapshot.content ?? [])] }
}
