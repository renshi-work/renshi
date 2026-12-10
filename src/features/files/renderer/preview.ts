import { fileExtension } from '../shared'

/** How a file is previewed (downloads, uploads, folder artifacts): images and PDFs over renshi-artifact://, the rest as text through IPC. */
export type PreviewKind = 'image' | 'pdf' | 'csv' | 'json' | 'text' | 'none'

export const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])
const TEXTS = new Set(['txt', 'md', 'log', 'xml', 'html', 'htm', 'svg', 'yaml', 'yml', 'ics', 'vcf'])

export const isImageFile = (file: string) => IMAGE_EXTENSIONS.has(fileExtension(file))

/** The extension first (servers often send application/octet-stream), the MIME type as a fallback. SVG is text, never rendered. */
export function previewKind(file: string, mimeType: string): PreviewKind {
  const ext = fileExtension(file)
  if (IMAGE_EXTENSIONS.has(ext)) return 'image'
  if (ext === 'pdf') return 'pdf'
  if (ext === 'csv' || ext === 'tsv') return 'csv'
  if (ext === 'json') return 'json'
  if (TEXTS.has(ext)) return 'text'
  if (mimeType === 'application/pdf') return 'pdf'
  if (mimeType === 'text/csv') return 'csv'
  if (mimeType === 'application/json') return 'json'
  if (mimeType.startsWith('text/')) return 'text'
  return 'none'
}

/**
 * Rows of a CSV (or TSV, with `delimiter` '\t'): quoted fields, doubled quotes, newlines
 * inside quotes, CRLF. Stops after `limit` rows.
 */
export function parseCsv(text: string, delimiter = ',', limit = Infinity): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length && rows.length < limit; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"' && !field) quoted = true
    else if (c === delimiter) {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if ((field || row.length) && rows.length < limit) rows.push([...row, field])
  return rows
}

/** Rows in the whole file: newlines outside quotes, plus a last line without one. */
export function csvRowCount(text: string): number {
  let rows = 0
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') quoted = !quoted
    else if (text[i] === '\n' && !quoted) rows++
  }
  return text.length && !text.endsWith('\n') ? rows + 1 : rows
}
