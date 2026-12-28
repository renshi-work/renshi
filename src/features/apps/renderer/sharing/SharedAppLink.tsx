import { useState } from 'react'
import { CheckIcon, CopyIcon, GlobeIcon, LockIcon, TriangleAlertIcon } from 'lucide-react'
import type { AppShareResult } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@renshi/design/components/input-group'
import { CopyDetailsButton } from '@/components/CopyDetailsButton'
import { systemClient } from '@/lib/clients'
import { report } from '@/lib/report'

export type SharedApp = Extract<AppShareResult, { ok: true }>

/** Who can add an app shared there, in one sentence. */
function audience({ visibility, organization }: SharedApp): string {
  if (visibility === 'public') return 'Public. Anyone with the link can add it.'
  const people = `People ${organization ? `in ${organization} ` : ''}with access to this repository can add it.`
  return visibility === 'private' ? `Private. ${people}` : people
}

/** An app just shared: the link to send, and who can use it. */
export function SharedAppLink({ shared }: { shared: SharedApp }) {
  const [copied, setCopied] = useState(false)
  const Icon = shared.visibility === 'public' ? GlobeIcon : LockIcon
  const copy = () => report(navigator.clipboard.writeText(shared.url).then(() => setCopied(true)), 'Could not copy')
  return (
    <>
      <InputGroup>
        <InputGroupInput readOnly aria-label="Link" variant="mono" value={shared.url} onFocus={(e) => e.currentTarget.select()} />
        <InputGroupAddon align="inline-end">
          <InputGroupButton variant="outline" onClick={copy}>
            {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
            {copied ? 'Copied' : 'Copy link'}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      <p className="flex items-start gap-2 text-muted-foreground">
        <Icon className="mt-0.5 size-4 shrink-0" />
        <span>
          {audience(shared)}{' '}
          {shared.manage && (
            <Button type="button" variant="link" size="inline" onClick={() => report(systemClient.openExternal(shared.manage!), 'Could not open the link')}>
              <span className="text-muted-foreground underline">Manage access</span>
            </Button>
          )}
        </span>
      </p>
      {shared.notice && (
        <div className="flex items-start gap-2">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" />
          <div className="flex min-w-0 flex-col items-start gap-2">
            <span className="wrap-anywhere">{shared.notice}</span>
            {shared.details && <CopyDetailsButton details={shared.details} />}
          </div>
        </div>
      )}
    </>
  )
}
