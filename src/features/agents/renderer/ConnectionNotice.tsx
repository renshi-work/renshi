import { useState } from 'react'
import { ArrowUpRightIcon, TriangleAlertIcon } from 'lucide-react'
import type { ProviderId } from '../../../shared/core/agents'
import { Alert, AlertDescription } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { settingsClient } from '@/lib/clients'
import { errorMessage } from '@/lib/errors'
import { providerName } from '../shared'

/**
 * An agent that works, but not as set up in Renshi (`ProviderStatus.attention`: DeepSeek's own saved key wins over the
 * API key saved here), with the button that opens the agent's own sign-in, where the user fixes it.
 */
export function ConnectionNotice({ provider, text }: { provider: ProviderId; text: string }) {
  const [error, setError] = useState('')
  return (
    <Alert>
      <TriangleAlertIcon />
      <AlertDescription className="flex flex-col items-start gap-2">
        <span>{text}</span>
        <Button variant="outline" size="sm" onClick={() => settingsClient.signInAgent(provider).catch((err) => setError(errorMessage(err)))}>
          Open {providerName(provider)}
          <ArrowUpRightIcon data-icon="inline-end" />
        </Button>
        {error && <span className="text-destructive">{error}</span>}
      </AlertDescription>
    </Alert>
  )
}
