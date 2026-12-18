import { ChartGanttIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'

/**
 * "Traced" under the message box, after the environment: this chat's turns go to the user's tracing tool. A narrow
 * composer keeps the icon alone, named for screen readers and on hover. Never cut; opens the project's Tracing tab.
 */
export function TracedMark({ onOpen }: { onOpen: () => void }) {
  return (
    <Button variant="quiet" size="xs" className="shrink-0" aria-label="Traced" title="Traced" onClick={onOpen}>
      <ChartGanttIcon data-icon="inline-start" />
      <span className="hidden @lg:inline">Traced</span>
    </Button>
  )
}
