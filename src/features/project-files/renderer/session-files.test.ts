import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectFile, ProjectFileChange, WatchedFile } from '../shared'
import { askUnsaved, sessionFiles } from './session-files'
import { openFileLink } from './file-links'

const main = vi.hoisted(() => {
  const listeners: Record<string, (event: never) => void> = {}
  const on = (event: string, listener: (event: never) => void) => {
    listeners[event] = listener
    return () => {}
  }
  return {
    listeners,
    sessions: { on },
    files: {
      on,
      readText: vi.fn(),
      write: vi.fn(),
      watch: vi.fn(async (_session: string, _files: WatchedFile[]) => {}),
      list: vi.fn(),
      keepUnsaved: vi.fn(async () => {}),
      unsaved: vi.fn(async (): Promise<{ path: string; text: string; base: { text: string; version: string } }[]> => [])
    }
  }
})
vi.mock('@/lib/clients', () => ({ sessionsClient: main.sessions }))
vi.mock('./client', () => ({ projectFilesClient: main.files }))
// The question's dialog is not drawn here.
vi.mock('../../files/renderer', async () => ({
  ...(await vi.importActual('../../files/renderer/page/open-files')),
  ...(await vi.importActual('../../files/renderer/page/links')),
  ...(await vi.importActual('../../files/renderer/page/unsaved-question'))
}))
vi.mock('../../files/renderer/page/UnsavedFilesDialog', () => ({ UnsavedFilesDialog: () => null }))
vi.mock('@/workspace/list-tab', () => ({ baseName: (path: string) => path.split('/').pop()! }))

const disk = (text: string, version = text): ProjectFile => ({ kind: 'text', text, version, size: text.length }) as ProjectFile
const settled = () => new Promise((resolve) => setTimeout(resolve, 5))
let ids = 0

describe('a session’s open files', () => {
  let session: string
  const changed = (change: Omit<ProjectFileChange, 'sessionId'>) => main.listeners.fileChanged({ sessionId: session, ...change } as never)
  beforeEach(() => {
    vi.clearAllMocks()
    session = `s${++ids}`
    main.files.readText.mockImplementation(async (_: string, path: string) => disk(`${path} one`))
  })

  it('watches what is open or edited, at the version shown', async () => {
    const files = sessionFiles(session)
    const leave = files.open('a.ts')
    await settled()
    files.open('b.ts')
    await settled()
    expect(main.files.watch.mock.lastCall).toEqual([session, [{ path: 'a.ts', version: 'a.ts one' }, { path: 'b.ts', version: 'b.ts one' }]])
    files.edit('a.ts', 'mine')
    leave()
    await settled()
    expect(main.files.watch.mock.lastCall![1].map((f) => f.path)).toEqual(['a.ts', 'b.ts'])
    files.discard(['a.ts'])
    expect(main.files.watch.mock.lastCall![1].map((f) => f.path)).toEqual(['b.ts'])
  })

  it('a change under unsaved edits waits for the user; another session’s says nothing here', async () => {
    const files = sessionFiles(session)
    files.open('a.ts')
    await settled()
    files.edit('a.ts', 'mine')
    main.files.readText.mockResolvedValue(disk('theirs'))
    main.listeners.fileChanged({ sessionId: 'another', path: 'a.ts', version: 'theirs', by: 'agent', writing: false } as never)
    await settled()
    expect(files.get('a.ts')!.theirs).toBeNull()
    changed({ path: 'a.ts', version: 'theirs', by: 'agent', writing: false })
    await settled()
    expect(files.get('a.ts')).toMatchObject({ text: 'mine', dirty: true, theirs: { by: 'agent', disk: { text: 'theirs' } } })
  })

  it('asks about a session’s unsaved edits, those an earlier window left too, and about nothing otherwise', async () => {
    expect(await askUnsaved([session])).toBe(true)
    session = `s${++ids}`
    main.files.unsaved.mockResolvedValueOnce([{ path: 'a.ts', text: 'mine', base: { text: 'a.ts one', version: 'a.ts one' } }])
    let answer: boolean | undefined
    void askUnsaved([session]).then((may) => (answer = may))
    await settled()
    expect(sessionFiles(session).unsaved()).toEqual(['a.ts'])
    expect(answer).toBeUndefined()
    // Asked again: the first question is a no, so whatever waited for it stays.
    const second = askUnsaved([session])
    await settled()
    expect(answer).toBe(false)
    main.listeners.deleted({ sessionId: session } as never)
    expect(sessionFiles(session).unsaved()).toEqual([])
    void second
  })

  it('a link opens the first file it may mean that is there', async () => {
    main.files.list.mockImplementation(async (_: string, dir: string) => (dir === 'src' ? [{ name: 'a.ts', path: 'src/a.ts', dir: false }] : []))
    const show = vi.fn()
    await openFileLink({ sessionId: session, cwd: '/p', from: 'docs', href: 'src/a.ts:3', show })
    expect(main.files.list.mock.calls.map((call) => call[1])).toEqual(['docs/src', 'src'])
    expect(show).toHaveBeenCalledWith('src/a.ts')
    const own = vi.fn((path: string) => path === 'docs/src/a.ts')
    await openFileLink({ sessionId: session, cwd: '/p', from: 'docs', href: 'src/a.ts', own, show })
    expect(show).toHaveBeenCalledTimes(1)
  })
})
