import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { ProjectFileChange } from '../shared'
import { SessionProjectFiles } from './slice'

/** What the window hears of its open files, with the real files of a temporary folder and short delays. */

const LOOK = 20
const SETTLE = 400
/** Several looks: enough for anything that was going to be told. */
const QUIET = LOOK * 8
const chat = 'c1' as ChatId
const other = 'c2' as ChatId

let cwd: string
let files: SessionProjectFiles
let events: ProjectFileChange[]
let working: Set<ChatId>
const slices: SessionProjectFiles[] = []

function open(heard: ProjectFileChange[], sessionId = 's1') {
  const slice = new SessionProjectFiles(
    {
      sessionId,
      draft: () => false,
      attachables: { list: () => [], add: () => {}, changed: () => {}, attachedTo: () => [], folder: () => cwd },
      cwd: () => cwd,
      appRepository: () => undefined,
      agentWorking: (except) => [...working].some((id) => id !== except),
      data: { fileComments: [] },
      events: { fileChanged: (change) => heard.push(change), commentsChanged: () => {} },
      unsavedDir: join(cwd, 'unsaved'),
      edited: () => {},
      save: () => {}
    },
    { lookMs: LOOK, settleMs: SETTLE }
  )
  slices.push(slice)
  return slice
}

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'renshi-watch-'))
  mkdirSync(join(cwd, 'src'))
  writeFileSync(join(cwd, 'src', 'a.ts'), 'one\n')
  writeFileSync(join(cwd, 'src', 'b.ts'), 'one\n')
  events = []
  working = new Set()
  files = open(events)
})
afterEach(() => {
  for (const slice of slices.splice(0)) slice.dispose()
  rmSync(cwd, { recursive: true, force: true })
})

const a = () => join(cwd, 'src', 'a.ts')
async function versionOf(path = 'src/a.ts') {
  const file = await files.readText(path)
  return file.kind === 'missing' ? null : file.version
}
const until = (count: number) => vi.waitFor(() => expect(events.length).toBeGreaterThanOrEqual(count), { timeout: 3000, interval: 5 })
/** Watches a.ts at the version on disk. */
const watchA = async () => files.watch([{ path: 'src/a.ts', version: await versionOf() }])

describe('a watched file', () => {
  it('is told once it changes, then once it has settled; other files are not', async () => {
    await watchA()
    writeFileSync(join(cwd, 'src', 'b.ts'), 'two\n')
    await wait(QUIET)
    expect(events).toEqual([])
    writeFileSync(a(), 'two\n')
    await until(2)
    const version = await versionOf()
    expect(events).toEqual([
      { sessionId: 's1', path: 'src/a.ts', version, by: 'other', writing: true },
      { sessionId: 's1', path: 'src/a.ts', version, by: 'other', writing: false }
    ])
  })

  it('is not told when only its time changed, or when it was written with the same text', async () => {
    await watchA()
    utimesSync(a(), 1, 1)
    writeFileSync(a(), 'one\n')
    await wait(QUIET)
    expect(events).toEqual([])
  })

  it('keeps `writing` while changes keep coming', async () => {
    await watchA()
    for (let i = 0; i < 8; i++) {
      appendFileSync(a(), `${i}\n`)
      await wait(SETTLE / 8)
    }
    expect(events.length).toBeGreaterThan(2)
    expect(events.every((e) => e.writing)).toBe(true)
    await vi.waitFor(() => expect(events.at(-1)?.writing).toBe(false), 3000)
    expect(events.filter((e) => !e.writing)).toHaveLength(1)
    expect(events.at(-1)?.version).toBe(await versionOf())
  })

  it('is followed through saves by rename, again and again', async () => {
    await watchA()
    for (let i = 1; i <= 3; i++) {
      writeFileSync(join(cwd, 'src', 'a.tmp'), `rename ${i}\n`)
      renameSync(join(cwd, 'src', 'a.tmp'), a())
      const version = await versionOf()
      await vi.waitFor(() => expect(events.at(-1)?.version).toBe(version), 3000)
    }
    expect(events.every((e) => e.version !== null)).toBe(true)
  })

  it('is told deleted (null), and again when it is back, its whole folder included', async () => {
    await watchA()
    rmSync(join(cwd, 'src'), { recursive: true })
    await until(1)
    expect(events[0]).toMatchObject({ version: null, writing: true })
    mkdirSync(join(cwd, 'src'))
    writeFileSync(a(), 'back\n')
    await vi.waitFor(() => expect(events.at(-1)?.version).toEqual(expect.any(String)), 3000)
    expect(events.at(-1)?.version).toBe(await versionOf())
  })

  it('deleted and made again at once is one change, never a deletion', async () => {
    await watchA()
    for (let i = 0; i < 10; i++) {
      unlinkSync(a())
      await wait(LOOK / 4)
      writeFileSync(a(), `round ${i}\n`)
      await wait(LOOK * 3)
    }
    expect(events.length).toBeGreaterThan(0)
    expect(events.filter((e) => e.version === null)).toEqual([])
  })

  it('changed between the window\'s read and the watch is told at once', async () => {
    const version = await versionOf()
    writeFileSync(a(), 'between\n')
    await files.watch([{ path: 'src/a.ts', version }])
    expect(events).toMatchObject([{ version: await versionOf(), writing: true }])
  })

  it('missing from the start (null), or watched with no version, is told from then on', async () => {
    await files.watch([{ path: 'src/new.ts', version: null }, { path: 'src/a.ts' }])
    await wait(QUIET)
    expect(events).toEqual([])
    writeFileSync(join(cwd, 'src', 'new.ts'), 'x\n')
    await until(1)
    expect(events[0]).toMatchObject({ path: 'src/new.ts', version: await versionOf('src/new.ts') })
  })

  it.runIf(process.platform !== 'win32')('is followed through its link, and when the link goes elsewhere', async () => {
    symlinkSync('a.ts', join(cwd, 'src', 'link.ts'))
    await files.watch([{ path: 'src/link.ts', version: await versionOf('src/link.ts') }])
    writeFileSync(a(), 'two\n')
    await until(1)
    expect(events[0]).toMatchObject({ path: 'src/link.ts', version: await versionOf() })
    writeFileSync(join(cwd, 'src', 'b.ts'), 'elsewhere\n')
    unlinkSync(join(cwd, 'src', 'link.ts'))
    symlinkSync('b.ts', join(cwd, 'src', 'link.ts'))
    const version = await versionOf('src/b.ts')
    await vi.waitFor(() => expect(events.at(-1)?.version).toBe(version), 3000)
  })
})

describe('who changed it', () => {
  it('is the agent while a chat of the session works, and settles when its turn ends', async () => {
    await watchA()
    working.add(chat)
    await wait(LOOK * 2)
    writeFileSync(a(), 'agent\n')
    await until(1)
    expect(events).toMatchObject([{ by: 'agent', writing: true }])
    // Written just before the end, seen after it: still the agent's, and already final.
    writeFileSync(a(), 'agent, at the end\n')
    files.turnEnded(chat)
    working.delete(chat)
    await until(2)
    const version = await versionOf()
    expect(events.at(-1)).toMatchObject({ version, by: 'agent', writing: false })
    await wait(SETTLE + QUIET)
    expect(events.filter((e) => !e.writing)).toHaveLength(1)
    writeFileSync(a(), 'me\n')
    await vi.waitFor(() => expect(events.at(-1)?.version).not.toBe(version), 3000)
    expect(events.at(-1)?.by).toBe('other')
  })

  it('stays `writing` after one chat\'s turn while another chat works', async () => {
    await watchA()
    working.add(chat).add(other)
    writeFileSync(a(), 'agent\n')
    await until(1)
    files.turnEnded(chat)
    working.delete(chat)
    await wait(LOOK * 2)
    expect(events).toHaveLength(1)
    await until(2)
    expect(events[1]).toMatchObject({ by: 'agent', writing: false })
  })
})

describe('this session\'s own saves', () => {
  it('are not told, however quick; the next change is', async () => {
    const version = await versionOf()
    await files.watch([{ path: 'src/a.ts', version }])
    for (let i = 0; i < 10; i++) {
      await files.write('src/a.ts', `mine ${i}\n`, version)
      await wait(i % 3 ? 0 : LOOK)
    }
    // Opened again with the version it had before the saves' answers.
    await files.watch([])
    await files.watch([{ path: 'src/a.ts', version }])
    await wait(QUIET)
    expect(events).toEqual([])
    writeFileSync(a(), 'one\n')
    await until(1)
    expect(events[0].version).toBe(version)
    // Back to what the session saved itself: a change all the same.
    writeFileSync(a(), 'mine 9\n')
    const last = await versionOf()
    await vi.waitFor(() => expect(events.at(-1)?.version).toBe(last), 3000)
  })

  it('are told to another session open on the same folder', async () => {
    const heard: ProjectFileChange[] = []
    const second = open(heard, 's2')
    const version = await versionOf()
    await files.watch([{ path: 'src/a.ts', version }])
    await second.watch([{ path: 'src/a.ts', version }])
    await files.write('src/a.ts', 'mine\n', version)
    await vi.waitFor(() => expect(heard).toMatchObject([{ sessionId: 's2', by: 'other' }]), 3000)
    expect(events).toEqual([])
  })
})

describe('the watch', () => {
  it('follows only the last list given, and nothing once the session is closed', async () => {
    await watchA()
    await files.watch([{ path: 'src/b.ts', version: await versionOf('src/b.ts') }])
    writeFileSync(a(), 'two\n')
    await wait(QUIET)
    expect(events).toEqual([])
    writeFileSync(join(cwd, 'src', 'b.ts'), 'two\n')
    files.dispose()
    await wait(QUIET)
    await files.watch([{ path: 'src/b.ts', version: 'another' }])
    await wait(QUIET)
    expect(events).toEqual([])
  })

  it('runs no timer while nothing is watched', async () => {
    const timers = vi.spyOn(globalThis, 'setTimeout')
    await files.watch([])
    expect(timers).not.toHaveBeenCalled()
    await watchA()
    await files.watch([])
    await wait(LOOK * 2)
    timers.mockClear()
    await wait(LOOK * 3)
    expect(timers).not.toHaveBeenCalled()
    timers.mockRestore()
    expect(existsSync(a()) && readFileSync(a(), 'utf8')).toBe('one\n')
  })
})
