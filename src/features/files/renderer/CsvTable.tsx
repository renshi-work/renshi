import { useMemo } from 'react'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@renshi/design/components/table'
import { csvRowCount, parseCsv } from './preview'

/** Rows of a CSV shown in the table (after its header). */
const CSV_ROWS = 200

/** A CSV or TSV file as a table: its header row, then up to 200 rows and a count. Each cell is a find block. */
export function CsvTable({ text, delimiter }: { text: string; delimiter: string }) {
  const [header, ...rows] = useMemo(() => parseCsv(text, delimiter, CSV_ROWS + 1), [text, delimiter])
  const total = useMemo(() => Math.max(0, csvRowCount(text) - 1), [text])
  if (!header) return <p className="text-xs text-muted-foreground">The file is empty.</p>
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            {header.map((cell, i) => (
              <TableHead key={i} data-find-block>
                {cell}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, r) => (
            <TableRow key={r}>
              {header.map((_, c) => (
                <TableCell key={c} data-find-block>
                  <span className="block font-mono">{row[c] ?? ''}</span>
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
        <TableCaption className="pb-2">
          {rows.length < total ? `Showing ${rows.length} of ${total.toLocaleString()} rows.` : `${total.toLocaleString()} row${total === 1 ? '' : 's'}.`}
        </TableCaption>
      </Table>
    </div>
  )
}

/** The delimiter of a CSV-like file from its name. */
export const csvDelimiter = (file: string) => (file.toLowerCase().endsWith('.tsv') ? '\t' : ',')
