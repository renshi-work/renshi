import type { TelemetryScope } from '../../shared/core/telemetry'
import { posthogOn, sentryOn } from './'

/** What this build sends, read from the senders' own checks: the on-screen notice (`telemetryNotice`) follows it. */
export const telemetryScope = (): TelemetryScope => ({
  crashReports: sentryOn(),
  usageData: posthogOn()
})
