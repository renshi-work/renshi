import { describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { Project } from '../../../shared/core/projects'
import type { TestBatch } from '../shared'
import { testsHandlers } from './handlers'
import type { SessionTests } from './session-tests'

const CHAT = 'chat-1' as ChatId

function handlers() {
  const batch = { kind: 'test-batch', id: 'b1', number: 1 } as TestBatch
  const tests = {
    list: vi.fn(async () => ({ config: 'playwright.config.ts', tests: [], projects: [], listedAt: 0, errors: [] })),
    run: vi.fn(async () => batch),
    stop: vi.fn(),
    log: vi.fn(() => 'Running 2 tests'),
    openTrace: vi.fn(async () => {}),
    file: vi.fn((_id: string, file: string) => `/p/.renshi/sessions/s1/test-batches/b1/${file}`),
    attach: vi.fn(async () => {})
  }
  const project = { path: '/p', name: 'p', addedAt: 0, git: true } as Project
  const deps = {
    tests: vi.fn(() => tests as unknown as SessionTests),
    chatTests: vi.fn(() => tests as unknown as SessionTests),
    detect: vi.fn(async () => project),
    showInFolder: vi.fn(),
    track: vi.fn()
  }
  return { handlers: testsHandlers(deps), deps, tests, batch, project }
}

describe('testsHandlers', () => {
  it('runs a batch in the open session and counts the cases asked for', async () => {
    const { handlers: h, deps, tests, batch } = handlers()
    expect(await h.run('s1', ['a', 'b'])).toBe(batch)
    expect(deps.tests).toHaveBeenCalledWith('s1')
    expect(tests.run).toHaveBeenCalledWith(['a', 'b'])
    expect(deps.track).toHaveBeenCalledWith('tests_run', { cases: 2 })
  })

  it("attaches cases to the chat's next message, through the chat's session", async () => {
    const { handlers: h, deps, tests } = handlers()
    await h.attach(CHAT, ['a'], 'b1')
    expect(deps.chatTests).toHaveBeenCalledWith(CHAT)
    expect(tests.attach).toHaveBeenCalledWith(CHAT, ['a'], 'b1')
  })

  it("shows a batch's file in the file manager, by its path inside the batch", async () => {
    const { handlers: h, deps, tests } = handlers()
    await h.reveal('s1', 'b1', 'output/shot.png')
    expect(tests.file).toHaveBeenCalledWith('b1', 'output/shot.png')
    expect(deps.showInFolder).toHaveBeenCalledWith('/p/.renshi/sessions/s1/test-batches/b1/output/shot.png')
  })

  it('looks for Playwright in a project again through the projects list', async () => {
    const { handlers: h, deps, project } = handlers()
    expect(await h.detect('/p')).toBe(project)
    expect(deps.detect).toHaveBeenCalledWith('/p')
  })

  it('passes list, stop, log and traces to the session', async () => {
    const { handlers: h, tests } = handlers()
    await h.list('s1', true)
    expect(tests.list).toHaveBeenCalledWith(true)
    await h.stop('s1')
    expect(tests.stop).toHaveBeenCalled()
    expect(await h.log('s1', 'b1')).toBe('Running 2 tests')
    await h.openTrace('s1', 'b1', 'output/trace.zip')
    expect(tests.openTrace).toHaveBeenCalledWith('b1', 'output/trace.zip')
  })
})
