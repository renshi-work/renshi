import type { UiEvent } from '../../../shared/core/telemetry'
import { systemClient } from '@/lib/clients'

/** A usage event from the interface: main checks it and sends it (or not, without telemetry). Never fails. */
export function trackUi(event: UiEvent) {
  void systemClient.track(event).catch(() => {})
}
