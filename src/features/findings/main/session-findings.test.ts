import { describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { Finding } from '../shared'
import { summarize, type FindingsSessionMeta } from './report'
import { SessionFindings, type FindingsHost } from './session-findings'

const A = 's1-c1' as ChatId
const B = 's1-c2' as ChatId

function hostWith(findings: Finding[] = []) {
  const meta = {
    id: 's1',
    title: 'Checkout',
    project: '/work/shop',
    cwd: '/work/shop',
    chats: [
      { id: A, provider: 'claude' },
      { id: B, provider: 'codex' }
    ]
  } as FindingsSessionMeta
  const added = vi.fn()
  const names = { claude: 'Claude Code', codex: 'Codex', copilot: 'Copilot' }
  // The session's findings folder.
  const files = new Map<string, Buffer>()
  const host = {
    findings,
    meta,
    events: { added },
    changed: vi.fn(),
    save: vi.fn(),
    agentName: (p: keyof typeof names) => names[p],
    saveScreenshot: vi.fn((id: string, jpeg: Buffer) => {
      files.set(`${id}.jpg`, jpeg)
      return `${id}.jpg`
    }),
    readScreenshot: (name: string) => files.get(name)
  } satisfies FindingsHost
  return { host, meta, added, files, findings: new SessionFindings(host) }
}

const check = (status: 'pass' | 'fail' | 'blocked', chatId = A): Finding => ({ id: status, type: 'check', title: status, status, ts: 0, chatId })

describe('SessionFindings', () => {
  it("counts the session's findings at load", () => {
    const { meta, findings } = hostWith([check('pass'), check('fail', B), { id: 'b', type: 'bug', title: 'b', ts: 0, chatId: B }])
    expect(meta.counts).toEqual({ passed: 1, failed: 1, blocked: 0, bugs: 1 })
    expect(findings.counts(B)).toEqual({ passed: 0, failed: 1, blocked: 0, bugs: 1 })
  })

  it("adds one in place for the chat: the session's and the chat's counts follow, the renderer hears it, the session saves", () => {
    const stored: Finding[] = []
    const { host, meta, added, findings } = hostWith(stored)
    const finding = findings.add({ type: 'check', title: 'Login rejects a wrong password', status: 'pass' }, A)
    expect(stored).toEqual([finding])
    expect(finding).toMatchObject({ chatId: A, title: 'Login rejects a wrong password', id: expect.any(String), ts: expect.any(Number) })
    expect(meta.counts).toEqual({ passed: 1, failed: 0, blocked: 0, bugs: 0 })
    expect(meta.chats[0].counts).toEqual({ passed: 1, failed: 0, blocked: 0, bugs: 0 })
    expect(meta.chats[1].counts).toBeUndefined()
    expect(added).toHaveBeenCalledWith({ sessionId: 's1', finding })
    expect(host.changed).toHaveBeenCalledTimes(1)
    expect(summarize(meta.chats[0].counts)).toBe('Finished: 1 passed.')
  })

  it('reports bugs by severity, then the checks', () => {
    const { findings } = hostWith([
      check('pass'),
      { id: 'b1', type: 'bug', title: 'Typo on the cart', severity: 'low', ts: 0 },
      { id: 'b2', type: 'bug', title: 'Pay | crashes', severity: 'critical', steps: ['Open the cart', 'Pay'], expected: 'Paid', actual: 'Crash', ts: 0 }
    ])
    const report = findings.report()
    expect(report).toMatch(/^# Test report: Checkout\n/)
    expect(report).toContain('- Agent: Claude Code, Codex')
    expect(report).toContain('1 checks: 1 passed, 0 failed, 0 blocked. 2 bugs filed.')
    expect(report.indexOf('[CRITICAL] Pay | crashes')).toBeLessThan(report.indexOf('[LOW] Typo on the cart'))
    expect(report).toContain('1. Open the cart\n2. Pay')
    expect(report).toContain('| PASS | pass |  |')
  })

  it('keeps a bug’s screenshot as a file beside the session, not in its file, and the report still holds the picture', () => {
    const stored: Finding[] = []
    const { host, files, findings } = hostWith(stored)
    const jpeg = Buffer.from('a jpeg')
    const bug = findings.add({ type: 'bug', title: 'Pay crashes', severity: 'high', screenshot: jpeg }, A)
    expect(bug.screenshotFile).toBe(`${bug.id}.jpg`)
    expect(files.get(bug.screenshotFile!)).toEqual(jpeg)
    expect(JSON.stringify(stored)).not.toContain('data:')
    expect(host.saveScreenshot).toHaveBeenCalledWith(bug.id, jpeg)
    expect(findings.report()).toContain(`![Screenshot of bug 1](data:image/jpeg;base64,${jpeg.toString('base64')})`)
  })

  it('files the bug without its screenshot when the file cannot be written', () => {
    const { host, findings } = hostWith()
    host.saveScreenshot.mockImplementation(() => {
      throw new Error('disk full')
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(findings.add({ type: 'bug', title: 'Pay crashes', screenshot: Buffer.from('x') }, A).screenshotFile).toBeUndefined()
  })

  it('moves a screenshot kept in the session file (older sessions) to its file, once, and saves the session', () => {
    const stored = [{ id: 'b1', type: 'bug', title: 'Old', ts: 0, screenshot: `data:image/jpeg;base64,${Buffer.from('old jpeg').toString('base64')}` }] as unknown as Finding[]
    const { host, files } = hostWith(stored)
    expect(stored[0]).toEqual({ id: 'b1', type: 'bug', title: 'Old', ts: 0, screenshotFile: 'b1.jpg' })
    expect(files.get('b1.jpg')?.toString()).toBe('old jpeg')
    expect(host.save).toHaveBeenCalledTimes(1)
    new SessionFindings(host)
    expect(host.saveScreenshot).toHaveBeenCalledTimes(1)
    expect(host.save).toHaveBeenCalledTimes(1)
  })

  it('says so when nothing was recorded', () => {
    expect(hostWith().findings.report()).toContain('No checks or bugs were recorded in this session.')
    expect(summarize({ passed: 0, failed: 0, blocked: 0, bugs: 0 })).toBe('Finished.')
  })
})
