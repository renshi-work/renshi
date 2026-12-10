import { useEffect, useState } from 'react'
import type { TelemetryScope } from '../../../shared/core/telemetry'
import { systemClient } from '@/lib/clients'
import { ignore } from '@/lib/report'

// A build constant: main is asked once per window.
let asked: Promise<TelemetryScope | null> | undefined

/** What this build sends to the Renshi team; null until main answers, or when it could not. */
export function useTelemetryScope(): TelemetryScope | null {
  const [scope, setScope] = useState<TelemetryScope | null>(null)
  useEffect(() => {
    let live = true
    asked ??= systemClient.telemetry().catch(() => null)
    void asked.then((answer) => live && setScope(answer)).catch(ignore)
    return () => {
      live = false
    }
  }, [])
  return scope
}
