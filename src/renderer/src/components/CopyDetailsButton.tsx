import { useState } from 'react'
import { Button } from '@renshi/design/components/button'
import { report } from '@/lib/report'

/** "Copy details": why an update failed, for whoever publishes the app. */
export function CopyDetailsButton({ details, size = 'xs' }: { details: string; size?: 'xs' | 'sm' }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      size={size}
      variant="outline"
      onClick={() =>
        report(navigator.clipboard.writeText(details).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }), 'Could not copy')
      }
    >
      {copied ? 'Copied' : 'Copy details'}
    </Button>
  )
}
