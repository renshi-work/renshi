import { describe, expect, it } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { Project } from '../../../shared/core/projects'
import type { ChatMeta, SessionMeta } from '../../../shared/core/sessions'
import { NO_PROJECT } from '../../../shared/core/no-project'
import { matchesQuery, orderedSessions, placeName, recentProjects, sessionShortcuts, sidebarSessions } from './sessions'

const chat = (extra: Partial<ChatMeta> = {}, slot = 1): ChatMeta =>
  ({ id: `c${slot}` as ChatId, slot, provider: 'claude', status: 'idle', ...extra }) as ChatMeta

const session = (id: string, at: number, extra: Partial<SessionMeta> = {}, chats: ChatMeta[] = [chat()]): SessionMeta =>
  ({ id, title: id, project: '/web-shop', cwd: '/web-shop', createdAt: 0, updatedAt: at, chats, activeChat: chats[0].id, ...extra }) as SessionMeta

const projects = [{ path: '/web-shop', name: 'Web shop', addedAt: 0, git: true }, { path: '/api', name: 'Mobile API', addedAt: 0, git: true }] as Project[]
const ids = (list: SessionMeta[]) => list.map((s) => s.id)
const all = { project: null, query: '' }

describe('sidebarSessions', () => {
  it('lists the user\'s turn by last activity, newest first; working ones apart', () => {
    const groups = sidebarSessions(
      [
        session('old', 1),
        session('new', 3),
        session('run', 5, {}, [chat({ status: 'running' })]),
        session('streamed', 9, { activityAt: 2 })
      ],
      projects,
      all
    )
    expect(ids(groups.list)).toEqual(['new', 'streamed', 'old'])
    expect(ids(groups.working)).toEqual(['run'])
    expect(groups.settled).toEqual([])
  })

  it('pins sessions waiting for an approval or an answer on top', () => {
    const { list } = sidebarSessions(
      [
        session('done', 9, {}, [chat({ unread: true })]),
        session('approval', 1, {}, [chat({ status: 'running', waiting: true, waitingFor: 'approval' })]),
        session('question', 2, {}, [chat({ status: 'running', waiting: true, waitingFor: 'question' })]),
        session('error', 8, {}, [chat({ status: 'error' })])
      ],
      projects,
      all
    )
    expect(ids(list)).toEqual(['question', 'approval', 'done', 'error'])
  })

  it('a session with one chat waiting and another running is in the list', () => {
    const mixed = session('mixed', 1, {}, [chat({ status: 'running' }, 1), chat({ status: 'running', waiting: true }, 2)])
    const done = session('done', 1, {}, [chat({ status: 'running' }, 1), chat({ unread: true }, 2)])
    const groups = sidebarSessions([mixed, done], projects, all)
    expect(ids(groups.list)).toEqual(['mixed', 'done'])
    expect(groups.working).toEqual([])
  })

  it('a queue still sending keeps the session in Working; a paused one puts it in the list', () => {
    const groups = sidebarSessions(
      [session('next', 1, {}, [chat({ queued: 2, unread: true })]), session('paused', 1, {}, [chat({ queued: 2, queuePaused: true })])],
      projects,
      all
    )
    expect(ids(groups.working)).toEqual(['next'])
    expect(ids(groups.list)).toEqual(['paused'])
  })

  it('orders Working by the oldest turn first', () => {
    const { working } = sidebarSessions(
      [session('late', 1, {}, [chat({ status: 'running', turnStartedAt: 20 })]), session('early', 1, {}, [chat({ status: 'running', turnStartedAt: 10 })])],
      projects,
      all
    )
    expect(ids(working)).toEqual(['early', 'late'])
  })

  it('puts settled sessions apart, the latest settled first, whatever their chats do', () => {
    const groups = sidebarSessions(
      [session('a', 9, { settledAt: 1 }), session('b', 1, { settledAt: 2 }), session('c', 1, { settledAt: 3 }, [chat({ status: 'running' })])],
      projects,
      all
    )
    expect(ids(groups.settled)).toEqual(['c', 'b', 'a'])
    expect(groups.list).toEqual([])
    expect(groups.working).toEqual([])
  })

  it('keeps one project', () => {
    const groups = sidebarSessions([session('web', 1), session('api', 2, { project: '/api' }), session('api-old', 1, { project: '/api', settledAt: 1 })], projects, {
      project: '/api',
      query: ''
    })
    expect(ids(groups.list)).toEqual(['api'])
    expect(ids(groups.settled)).toEqual(['api-old'])
  })

  describe('with a query', () => {
    const sessions = [
      session('Smoke test staging', 3, { worktree: { branch: 'smoke-2-14', base: 'origin/main' } }, [chat({ status: 'running' })]),
      session('Checkout flow', 2),
      session('Smoke test old', 1, { settledAt: 1 }),
      session('Push notifications', 1, { project: '/api' })
    ]

    it('matches the title, any case; open ones as usual, settled ones apart', () => {
      const groups = sidebarSessions(sessions, projects, { project: null, query: 'SMOKE' })
      expect(ids(groups.working)).toEqual(['Smoke test staging'])
      expect(ids(groups.settled)).toEqual(['Smoke test old'])
      expect(groups.list).toEqual([])
    })

    it('matches the project name and the branch', () => {
      expect(ids(sidebarSessions(sessions, projects, { project: null, query: 'mobile' }).list)).toEqual(['Push notifications'])
      expect(ids(sidebarSessions(sessions, projects, { project: null, query: '2-14' }).working)).toEqual(['Smoke test staging'])
    })

    it('a project unknown to the list matches by its folder name', () => {
      expect(ids(sidebarSessions([session('x', 1, { project: '/gone/legacy-app' })], [], { project: null, query: 'legacy' }).list)).toEqual(['x'])
    })

    it('every word must match somewhere', () => {
      expect(ids(sidebarSessions(sessions, projects, { project: null, query: 'checkout web' }).list)).toEqual(['Checkout flow'])
      expect(ids(sidebarSessions(sessions, projects, { project: null, query: 'checkout mobile' }).list)).toEqual([])
    })

    it('respects the project', () => {
      expect(ids(sidebarSessions(sessions, projects, { project: '/api', query: 'smoke' }).working)).toEqual([])
    })

    it('blank is no query', () => {
      expect(sidebarSessions(sessions, projects, { project: null, query: '  ' }).list).toHaveLength(2)
    })
  })
})

describe('orderedSessions', () => {
  it('the list as shown, then Working; never Settled', () => {
    const order = orderedSessions([
      session('run', 9, {}, [chat({ status: 'running' })]),
      session('old', 1),
      session('settled', 9, { settledAt: 1 }),
      session('new', 5),
      session('ask', 0, {}, [chat({ waiting: true, status: 'running' })])
    ])
    expect(ids(order)).toEqual(['ask', 'new', 'old', 'run'])
  })

  it('keeps the project chosen in the chip', () => {
    const order = orderedSessions([session('a', 2), session('b', 1, { project: '/other' })], '/other')
    expect(ids(order)).toEqual(['b'])
  })
})

describe('sessionShortcuts', () => {
  it('numbers the list then Working, stops at nine, never Settled', () => {
    const many = Array.from({ length: 10 }, (_, i) => session(`s${i}`, 100 - i))
    const shortcuts = sessionShortcuts([
      session('run', 200, {}, [chat({ status: 'running' })]),
      session('settled', 300, { settledAt: 1 }),
      ...many
    ])
    expect([...shortcuts]).toEqual([...many.slice(0, 8).map((s, i) => [s.id, i + 1]), ['s8', 9]])
    expect(shortcuts.has('run')).toBe(false)
    expect(shortcuts.has('settled')).toBe(false)
  })

  it('follows the chip\'s project', () => {
    const shortcuts = sessionShortcuts([session('a', 2), session('b', 1, { project: '/other' }), session('run', 0, { project: '/other' }, [chat({ status: 'running' })])], '/other')
    expect([...shortcuts]).toEqual([['b', 1], ['run', 2]])
  })
})

describe('matchesQuery', () => {
  it('every word, anywhere, any case; blank matches all', () => {
    expect(matchesQuery('Notifications', 'NOTIF')).toBe(true)
    expect(matchesQuery('Sprint board', 'board spr')).toBe(true)
    expect(matchesQuery('Sprint board', 'board x')).toBe(false)
    expect(matchesQuery('Anything', '  ')).toBe(true)
  })
})

describe('No project', () => {
  const app = session('Habit tracker', 3, { project: NO_PROJECT, cwd: '/home/u/renshi/no-project/x' })
  const sessions = [session('web', 2), app, session('run', 1, { project: NO_PROJECT }, [chat({ status: 'running' })])]

  it('the chip keeps its sessions, and the search finds them by "No project"', () => {
    expect(ids(sidebarSessions(sessions, projects, { project: NO_PROJECT, query: '' }).list)).toEqual(['Habit tracker'])
    expect(ids(sidebarSessions(sessions, projects, { project: null, query: 'no project' }).list)).toEqual(['Habit tracker'])
    expect([...sessionShortcuts(sessions, NO_PROJECT)]).toEqual([['Habit tracker', 1], ['run', 2]])
  })

  it('is named "No project", and never a recent project', () => {
    expect(placeName(NO_PROJECT, projects)).toBe('No project')
    expect(placeName('/api', projects)).toBe('Mobile API')
    expect(recentProjects(sessions, projects)).toEqual(['/web-shop', '/api'])
  })
})
