import { useEffect, useState, type ReactNode } from 'react'
import { useDomFind, useFind } from '../../../find/renderer'
import { CsvTable, csvDelimiter } from '../CsvTable'

/** A CSV or TSV file as a table, with find; it is edited and commented in its source. */
export function TableView({ name, text, findSlot, onFindBottom }: { name: string; text: string; findSlot: (bar: ReactNode) => ReactNode; onFindBottom: (bottom: number) => void }) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const find = useFind({ target: useDomFind(scroller, scroller), scroller })
  useEffect(() => onFindBottom(find.bottom), [onFindBottom, find.bottom])
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {findSlot(find.bar)}
      <div ref={setScroller} tabIndex={-1} className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4 outline-none">
        <CsvTable text={text} delimiter={csvDelimiter(name)} />
      </div>
      {find.marks}
    </div>
  )
}
