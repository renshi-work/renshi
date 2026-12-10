import type { ReactNode } from 'react'

/** Label and value pairs of an item's page; rows with nothing to show (null, false, '') are left out. */
export function DetailFacts({ rows }: { rows: Array<[label: string, value: ReactNode]> }) {
  const shown = rows.filter(([, value]) => value !== null && value !== undefined && value !== false && value !== '')
  if (!shown.length) return null
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
      {shown.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 wrap-break-word">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
