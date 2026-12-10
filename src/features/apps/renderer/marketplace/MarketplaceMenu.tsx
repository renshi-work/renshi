import { useState } from 'react'
import { MoreHorizontalIcon, RefreshCwIcon, Trash2Icon } from 'lucide-react'
import type { AppRepositoryInfo } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Spinner } from '@renshi/design/components/spinner'
import { appsClient } from '../client'
import { report } from '@/lib/report'

/** The Marketplace's ⋯, once there is a repository apps are shared from: look for updates, and stop following one. */
export function MarketplaceMenu({ repositories, onRemove }: { repositories: AppRepositoryInfo[]; onRemove: (id: string) => void }) {
  const [checking, setChecking] = useState(false)
  const check = () => {
    setChecking(true)
    // Offline shows nothing: updates are not found until the connection is back.
    report(appsClient.checkUpdates()
      .catch(() => {})
      .finally(() => setChecking(false)), 'Could not look for updates')
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="More">
          {checking ? <Spinner /> : <MoreHorizontalIcon />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem disabled={checking} onSelect={check}>
          <RefreshCwIcon />
          Check for updates
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {repositories.map((r) => (
          <DropdownMenuItem key={r.id} onSelect={() => onRemove(r.id)}>
            <Trash2Icon />
            <span className="truncate">Remove {r.name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
