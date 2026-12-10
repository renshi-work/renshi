import { useEffect, useState, type RefObject } from 'react'
import type { BrowserFind } from '../shared'
import { FindBar, countLabel } from '../../find/renderer'

/** Typing waits this long before searching, so a long page is not searched for every prefix. */
const SEARCH_DELAY_MS = 120

/**
 * Find in page: its own row between the browser toolbar and the page (the page is a native view, so nothing can float
 * over it), the documents' FindBar with only what Chromium's find has: field, count, previous, next, close. Enter goes
 * to the next match, Shift+Enter to the previous one, Esc closes. Keyed by tab by its parent: each tab keeps its own
 * search in main.
 */
export function BrowserFindBar({
  find,
  inputRef,
  onSearch,
  onStep,
  onClose
}: {
  find: BrowserFind
  inputRef: RefObject<HTMLInputElement | null>
  onSearch: (query: string) => void
  onStep: (query: string, step: 'next' | 'previous') => void
  onClose: () => void
}) {
  const [query, setQuery] = useState(find.query)
  useEffect(() => {
    if (query === find.query) return
    const timer = setTimeout(() => onSearch(query), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
    // Only the typed text starts a search; main's echo of it does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

  const step = (offset: 1 | -1) => {
    if (!query) return
    // Typed faster than the search started: search first, from the top.
    if (query !== find.query) onSearch(query)
    else onStep(query, offset > 0 ? 'next' : 'previous')
  }
  const searched = !!query && query === find.query

  return (
    <FindBar
      label="Find in page"
      query={query}
      onQueryChange={setQuery}
      count={countLabel(searched ? { count: find.matches, index: find.active - 1, capped: false } : null)}
      // Typed but not searched yet: Enter searches.
      canStep={!!query && (!searched || find.matches > 0)}
      onStep={step}
      onClose={onClose}
      findRef={inputRef}
      tooltipSide="top"
    />
  )
}
