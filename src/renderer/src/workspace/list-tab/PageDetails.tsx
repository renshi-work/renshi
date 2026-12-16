import type { ReactNode } from 'react'
import { TechnicalDetails } from './TechnicalDetails'

/** "Technical details" under a page that scrolls by itself: folded, one line at the bottom; open, at most half the pane. */
export function PageDetails({ children }: { children: ReactNode }) {
  return (
    <div className="max-h-1/2 shrink-0 overflow-y-auto border-t px-4 py-2.5">
      <TechnicalDetails bare>{children}</TechnicalDetails>
    </div>
  )
}
