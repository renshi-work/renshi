import { describe, expect, it, vi } from 'vitest'
import type { CreateSessionOptions, SessionMeta } from '../../shared/core/sessions'
import { sessionsHandlers, type SessionHandle, type SessionsHandlersDeps, type SessionsManager } from './sessions'

const meta = (id: string) => ({ id, title: 'Session', cwd: `/work/${id}` }) as SessionMeta
const OPTS = { project: '/code/shop', model: 'opus', profile: 'builtin:qa' } as CreateSessionOptions

function handlersWith(manager: Partial<SessionsManager> = {}, patch: Partial<SessionsHandlersDeps> = {}) {
  const session: SessionHandle = { meta: meta('s1'), rename: vi.fn(), setUnread: vi.fn(), setSettled: vi.fn() }
  const m: SessionsManager = {
    list: () => [meta('s1')],
    create: vi.fn(async () => meta('s2')),
    quickStart: vi.fn(async () => ({ meta: meta('s1'), created: false })),
    reconfigure: vi.fn(async (id: string) => meta(id)),
    drafts: { create: vi.fn(async () => meta('d1')), move: vi.fn(async (id: string) => meta(id)), returned: async () => [], discard: vi.fn() },
    get: () => null,
    delete: vi.fn(async () => {}),
    session: (id) => {
      if (id !== 's1') throw new Error('That session no longer exists.')
      return session
    },
    activate: vi.fn(),
    respondPermission: vi.fn(),
    answerQuestions: vi.fn(),
    ...manager
  }
  const deps: SessionsHandlersDeps = {
    manager: () => m,
    openPath: vi.fn(async () => ''),
    telemetryProfile: (id) => ({ profile_id: id ?? 'none', profile_created_by: id?.startsWith('builtin:') ? 'renshi' : 'user' }),
    track: vi.fn(),
    ...patch
  }
  return { handlers: sessionsHandlers(deps), deps, manager: m, session }
}

describe('sessionsHandlers', () => {
  it('counts a created session once it exists, and a quick start only when it made one, from its first chat', async () => {
    const chatOf = (id: string, provider: string, profile: string) =>
      ({ ...meta(id), activeChat: `${id}-c1`, chats: [{ id: `${id}-c1`, sessionId: id, provider, model: 'opus', profile }] }) as unknown as SessionMeta
    const { handlers, deps, manager } = handlersWith({ create: vi.fn(async () => chatOf('s2', 'claude', 'builtin:qa')) })
    await handlers.create(OPTS)
    expect(await handlers.quickStart(OPTS)).toEqual(meta('s1'))
    vi.mocked(manager.quickStart).mockResolvedValueOnce({ meta: chatOf('s3', 'codex', 'mine'), created: true })
    await handlers.quickStart({ ...OPTS, provider: 'codex', profile: 'mine' })
    expect(vi.mocked(deps.track).mock.calls).toEqual([
      ['session_created', { cli: 'claude', session_id: 's2', chat_id: 's2-c1', model: 'opus', profile_id: 'builtin:qa', profile_created_by: 'renshi', by: 'user' }],
      ['session_created', { cli: 'codex', session_id: 's3', chat_id: 's3-c1', model: 'opus', profile_id: 'mine', profile_created_by: 'user', by: 'user', blank: true }]
    ])
  })

  it('counts nothing when the session could not be made', async () => {
    const { handlers, deps } = handlersWith({ create: vi.fn(async () => Promise.reject(new Error('Could not create the separate copy'))) })
    await expect(handlers.create(OPTS)).rejects.toThrow('separate copy')
    expect(deps.track).not.toHaveBeenCalled()
  })

  it('deletes and makes a session again through the manager (which closes its terminals)', async () => {
    const { handlers, manager } = handlersWith()
    vi.mocked(manager.reconfigure).mockResolvedValueOnce(meta('s9'))
    expect((await handlers.reconfigure('s1', { worktree: false })).id).toBe('s9')
    await handlers.delete('s2')
    expect(manager.delete).toHaveBeenCalledWith('s2')
  })

  it('a draft is prepared, moved and dropped, and not counted as a session', async () => {
    const { handlers, deps, manager } = handlersWith()
    expect((await handlers.draft(OPTS)).id).toBe('d1')
    await handlers.moveDraft('d1', '/code/site')
    await handlers.discardDraft('d1')
    expect(manager.drafts.move).toHaveBeenCalledWith('d1', '/code/site')
    expect(manager.drafts.discard).toHaveBeenCalledWith('d1')
    expect(deps.track).not.toHaveBeenCalled()
  })

  it('renames, marks read and settles on the session itself', async () => {
    const { handlers, session } = handlersWith()
    await handlers.rename('s1', 'Checkout')
    await handlers.setUnread('s1', true)
    await handlers.setSettled('s1', true)
    expect(session.rename).toHaveBeenCalledWith('Checkout')
    expect(session.setUnread).toHaveBeenCalledWith(true)
    expect(session.setSettled).toHaveBeenCalledWith(true)
    expect(() => handlers.rename('gone', 'x')).toThrow('That session no longer exists.')
  })

  it("opens the session's folder, and says why when the file manager cannot", async () => {
    const { handlers, deps } = handlersWith()
    await handlers.reveal('s1')
    expect(deps.openPath).toHaveBeenCalledWith('/work/s1')
    vi.mocked(deps.openPath).mockResolvedValueOnce('No such folder')
    await expect(handlers.reveal('s1')).rejects.toThrow('No such folder')
  })
})
