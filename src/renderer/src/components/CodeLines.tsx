import type { Ref } from 'react'
import { useHighlightedCode } from '@/hooks/use-highlighted-code'

/** Larger files are shown without syntax highlighting. */
export const HIGHLIGHT_LIMIT = 200 * 1024

/**
 * A text file with line numbers and highlighting, filling its slot and scrolling vertically. Each line is a find
 * block, its number skipped (features/find use-dom-find.ts); `scrollerRef` gets the element that scrolls.
 */
export function CodeLines({ text, language, scrollerRef }: { text: string; language: string; scrollerRef?: Ref<HTMLDivElement> }) {
  const lines = useHighlightedCode(text, language)
  return (
    // A plain scroller: Radix ScrollArea lays its content out as a table, which keeps long lines from wrapping.
    <div ref={scrollerRef} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto outline-none">
      <div className="py-1 font-mono text-xs/5">
        {lines.map((line, i) => (
          <div key={i} className="flex">
            <span data-find-skip className="w-12 shrink-0 pr-3 text-right text-muted-foreground/60 select-none">{i + 1}</span>
            {/* Long lines wrap under their own start, the number stays on the first row. */}
            <span data-find-block className="min-w-0 flex-1 pr-4 wrap-break-word whitespace-pre-wrap">{line}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
