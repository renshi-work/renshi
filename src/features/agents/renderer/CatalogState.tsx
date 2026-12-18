import { RefreshCwIcon } from 'lucide-react'
import type { ProviderId } from '../../../shared/core/agents'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { cn } from '@/lib/utils'
import { providerName, type AgentCatalog } from '../shared'
import { refreshCatalog } from './use-catalogs'

/**
 * How reading an agent's models goes, where its models would be: the model picker and Settings → Default models share
 * these. A list read again keeps its models on screen with `CatalogSpinner` beside the agent's name.
 */

/** Beside an agent's name while its models are being read again. */
export function CatalogSpinner({ provider, catalog }: { provider: ProviderId; catalog: AgentCatalog }) {
  if (!catalog.refreshing) return null
  return <Spinner className="ml-auto size-3 shrink-0" aria-label={`Reading ${providerName(provider)}’s models`} />
}

/** In place of the models while the agent has not said them yet. */
export function CatalogLoading({ className }: { className?: string }) {
  return (
    <div role="status" className={cn('flex items-center gap-2 text-sm text-muted-foreground', className)}>
      <Spinner aria-hidden className="size-4" />
      Loading models…
    </div>
  )
}

/**
 * In place of the models when the agent could not say them: what it said, in its words, then "Try again" (read again
 * now) and "Configure ‹agent›" (its Settings tab), when there is somewhere to go.
 */
export function CatalogError({
  provider,
  catalog,
  onConfigure,
  focus,
  className
}: {
  provider: ProviderId
  catalog: AgentCatalog
  onConfigure?: () => void
  /** Focus "Try again" when it shows (the picker opened on it). */
  focus?: boolean
  className?: string
}) {
  const name = providerName(provider)
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <div className="flex flex-col gap-0.5">
        <p role="alert" className="text-sm">
          Could not read {name}’s models
        </p>
        {catalog.error && <p className="line-clamp-3 text-xs wrap-break-word text-muted-foreground">{catalog.error}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="xs" autoFocus={focus} onClick={() => refreshCatalog(provider, true)}>
          <RefreshCwIcon data-icon="inline-start" />
          Try again
        </Button>
        {onConfigure && (
          <Button variant="outline" size="xs" onClick={onConfigure}>
            Configure {name}
          </Button>
        )}
      </div>
    </div>
  )
}
