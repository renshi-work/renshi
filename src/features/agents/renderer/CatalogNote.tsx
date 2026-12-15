import { RefreshCwIcon } from 'lucide-react'
import type { ProviderId } from '../../../shared/core/agents'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { cn } from '@/lib/utils'
import { providerName, type AgentCatalog } from '../shared'
import { listNote } from './pickers'
import { refreshCatalog } from './use-catalogs'

/** Beside an agent's name while its models are being read again. */
export function CatalogSpinner({ provider, catalog }: { provider: ProviderId; catalog: AgentCatalog }) {
  if (!catalog.refreshing) return null
  return <Spinner className="ml-auto size-3 shrink-0" aria-label={`Reading ${providerName(provider)}’s models`} />
}

/** Under an agent's models when it did not answer: where this list comes from, and "Try again". */
export function CatalogNote({ provider, catalog, className }: { provider: ProviderId; catalog: AgentCatalog; className?: string }) {
  if (!catalog.failed) return null
  return (
    <div className={cn('flex items-center justify-between gap-2', className)}>
      <span className="min-w-0 text-xs text-muted-foreground">{listNote(provider, catalog)}</span>
      <Button variant="ghost" size="xs" disabled={catalog.refreshing} onClick={() => refreshCatalog(provider, true)}>
        <RefreshCwIcon data-icon="inline-start" />
        Try again
      </Button>
    </div>
  )
}
