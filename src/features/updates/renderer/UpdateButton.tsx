import { useState } from 'react'
import { ArrowUpIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { updatesClient } from './client'
import { useUpdateState } from './use-update-state'
import { cn } from '@/lib/utils'

/** The round button at the right of the sidebar's footer, next to Settings, once a new version has downloaded: like the toast's Update, it quits, installs it and relaunches. */
export function UpdateButton({ className }: { className?: string }) {
  const update = useUpdateState()
  const [installing, setInstalling] = useState(false)
  if (update?.status !== 'ready') return null
  const label = update.version ? `Restart to update to Renshi ${update.version}` : 'Restart to update'
  return (
    <Button
      variant="secondary"
      size="icon-sm"
      title={label}
      aria-label={label}
      disabled={installing}
      className={cn('rounded-full', className)}
      onClick={() => {
        setInstalling(true)
        void updatesClient.install().then(setInstalling, () => setInstalling(false))
      }}
    >
      {installing ? <Spinner /> : <ArrowUpIcon />}
    </Button>
  )
}
