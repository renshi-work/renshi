import { describe, expect, it } from 'vitest'
import { telemetryNotice } from './telemetry'

const scope = (crashReports: boolean, usageData: boolean) => ({ crashReports, usageData })

describe('telemetryNotice', () => {
  it('names crash reports and usage data in a release build', () => {
    expect(telemetryNotice(scope(true, true))).toEqual({
      line: 'Renshi sends crash reports and usage data to the Renshi team.',
      row: 'Crash reports and usage data.'
    })
  })

  it('says only what a build with one key sends', () => {
    expect(telemetryNotice(scope(true, false))?.line).toBe('Renshi sends crash reports to the Renshi team.')
    expect(telemetryNotice(scope(false, true))?.row).toBe('Usage data.')
  })

  it('says nothing when nothing is sent', () => {
    expect(telemetryNotice(scope(false, false))).toBeNull()
  })
})
