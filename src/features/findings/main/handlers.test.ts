import { describe, expect, it, vi } from 'vitest'
import { findingsHandlers, type FindingsHandlersDeps } from './handlers'
import type { SessionFindings } from './session-findings'

function handlersWith(saveAs: FindingsHandlersDeps['saveAs']) {
  const findings = { report: () => '# Test report' } as unknown as SessionFindings
  const deps: FindingsHandlersDeps = {
    session: (id) => {
      if (id !== 's1') throw new Error('That session no longer exists.')
      return { findings, project: '/work/shop' }
    },
    saveAs: vi.fn(saveAs),
    writeFile: vi.fn(),
    showInFolder: vi.fn(),
    track: vi.fn()
  }
  return { handlers: findingsHandlers(deps), deps }
}

describe('findings handlers', () => {
  it('saves the report where the user picks, shows it and counts it', async () => {
    const { handlers, deps } = handlersWith(async () => '/tmp/report.md')
    expect(await handlers.exportReport('s1')).toBe('/tmp/report.md')
    expect(deps.saveAs).toHaveBeenCalledWith(expect.stringMatching(/^test-report-shop-\d{4}-\d\d-\d\d\.md$/))
    expect(deps.writeFile).toHaveBeenCalledWith('/tmp/report.md', '# Test report')
    expect(deps.showInFolder).toHaveBeenCalledWith('/tmp/report.md')
    expect(deps.track).toHaveBeenCalledWith('report_exported')
  })

  it('writes nothing when the user cancels', async () => {
    const { handlers, deps } = handlersWith(async () => null)
    expect(await handlers.exportReport('s1')).toBeNull()
    expect(deps.writeFile).not.toHaveBeenCalled()
    expect(deps.showInFolder).not.toHaveBeenCalled()
  })

  it('refuses a session that is not open', async () => {
    const { handlers } = handlersWith(async () => '/tmp/report.md')
    await expect(handlers.exportReport('gone')).rejects.toThrow('That session no longer exists.')
  })
})
