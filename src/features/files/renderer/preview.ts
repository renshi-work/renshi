import { fileExtension } from '../shared'

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])

export const isImageFile = (file: string) => IMAGE_EXTENSIONS.has(fileExtension(file))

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
