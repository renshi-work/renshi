import { describe, expect, it, vi } from 'vitest'
import { ChatApps, type ChatAppsHost } from './chat-apps'

// What own-source reaches in main: not used by these rules.
vi.mock('../files/page-files', () => ({}))

const { checkedAnswer, mcpTool } = await import('./own-source')

/** The app's files: those under /data, as `existingAppFile` would find them. */
const resolve = (path: string) => {
  if (!path.startsWith('/data/')) throw new Error(`“${path}” is not one of the app's files`)
  return path
}

describe("an app's own tool's answer", () => {
  it("gives the agent the text and the app's pictures, and the person the files and the page", () => {
    const raw = { text: 'Batch 1 failed', images: ['/data/a.png'], files: [{ path: '/data/a.png' }, { path: '/data/video.webm', name: ' video ' }], open: { label: 'Show in Testing', path: '/batches/1' } }
    expect(checkedAnswer(raw, resolve)).toEqual({
      answer: { text: 'Batch 1 failed', images: ['/data/a.png'] },
      person: { files: [{ path: '/data/a.png' }, { path: '/data/video.webm', name: 'video' }], open: { label: 'Show in Testing', path: '/batches/1' } }
    })
  })

  it("leaves out a file that is not the app's, and tells the agent why", () => {
    const { answer, person } = checkedAnswer({ text: 'Done', images: ['/etc/passwd'], files: [{ path: '/Users/me/.ssh/id_rsa' }] }, resolve)
    expect(answer).toEqual({ text: "Done\n(“/etc/passwd” is not one of the app's files)\n(“/Users/me/.ssh/id_rsa” is not one of the app's files)" })
    expect(person).toEqual({})
  })

  it('refuses what is no answer, and a page that is no path of the app', () => {
    expect(() => checkedAnswer({ images: [] }, resolve)).toThrow(/forAgent gave no answer Renshi reads \(text: /)
    expect(() => checkedAnswer({ text: 'x', open: { label: 'Open', path: 'https://evil.example' } }, resolve)).toThrow(/open\.path/)
  })

  it('lists a tool for the agents with when it asks, which the Tools tab keeps', () => {
    expect(mcpTool({ name: 'run_tests', title: 'Run tests', description: 'Runs.', asks: 'command', inputSchema: { type: 'object' } })).toEqual({
      name: 'run_tests',
      title: 'Run tests',
      description: 'Runs.',
      inputSchema: { type: 'object' },
      annotations: { title: 'Run tests' },
      _meta: { 'renshi/asks': 'command' }
    })
  })
})

describe("what a chat keeps of an app's answers for their rows", () => {
  const chat = () => new ChatApps({} as ChatAppsHost)

  it('gives each row what its own call gave, once, the same input in any order of keys', () => {
    const apps = chat()
    apps.answered('mcp__t__read', { batch: 1, test: 'a' }, { holder: 'i', open: { label: 'A', path: '/a' } })
    apps.answered('mcp__t__read', { batch: 1, test: 'b' }, { holder: 'i', open: { label: 'B', path: '/b' } })
    expect(apps.takeAnswer('mcp__t__read', { test: 'b', batch: 1 })?.open?.label).toBe('B')
    expect(apps.takeAnswer('mcp__t__read', { test: 'b', batch: 1 })?.open?.label).toBe('A')
    expect(apps.takeAnswer('mcp__t__read', {})).toBeUndefined()
  })

  it('forgets an answer no row took after 15 minutes', () => {
    vi.useFakeTimers()
    const apps = chat()
    apps.answered('mcp__t__run', {}, { holder: 'i' })
    vi.advanceTimersByTime(16 * 60_000)
    apps.answered('mcp__t__other', {}, { holder: 'i' })
    expect(apps.takeAnswer('mcp__t__run', {})).toBeUndefined()
    vi.useRealTimers()
  })
})
