import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatgptSkillsView } from '../shared'
import { MAX_FILE_BYTES, STALE_MS, accountKey, chatgptSkill, createChatgptSkills, keptPath, parseSkillList, textOf, type ChatgptSignIn } from './chatgpt'

/** A skill as `hazelnuts` lists it, its files' contents beside. */
interface Fixture {
  id: string
  name?: string
  description?: string
  enabled?: boolean
  version?: string | number
  checksum?: string | null
  files: Record<string, string | Uint8Array | { size: number }>
}

const listed = (f: Fixture) => ({
  id: f.id,
  name: f.name ?? f.id,
  display_name: null,
  description: f.description ?? 'Listed description',
  enabled: f.enabled ?? true,
  in_my_list: true,
  latest_version_no: f.version ?? '1',
  default_version_no: '1',
  check_sum_hash: f.checksum ?? null,
  files: Object.fromEntries(Object.entries(f.files).map(([path, c]) => [path, { start: 0, length: typeof c === 'string' ? Buffer.byteLength(c) : 'size' in c ? c.size : c.length }])),
  permissions: {}
})

const skillMd = (name: string, body = 'Do the thing.') => `---\nname: ${name}\ndescription: Use for ${name}\n---\n\n${body}\n`

/** ChatGPT's two endpoints over the fixtures; every call is noted. */
function chatgpt(fixtures: Fixture[]) {
  const state = { fixtures, token: 'good', listShape: undefined as unknown, failList: 0, calls: [] as Array<{ url: string; path?: string; auth?: string; account?: string }> }
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>
    const path = init.body ? (JSON.parse(init.body as string) as { path: string }).path : undefined
    state.calls.push({ url, path, auth: headers.Authorization, account: headers['ChatGPT-Account-Id'] })
    if (headers.Authorization !== `Bearer ${state.token}`) return new Response('{}', { status: 401 })
    if (url.includes('?scope=installed')) {
      if (state.failList) return new Response('', { status: state.failList })
      return Response.json(state.listShape ?? { hazelnuts: state.fixtures.map(listed) })
    }
    const id = decodeURIComponent(/hazelnuts\/([^/]+)\/files\/download$/.exec(url)![1]!)
    const content = state.fixtures.find((f) => f.id === id)?.files[path!]
    if (content === undefined) return new Response('', { status: 404 })
    if (typeof content === 'object' && 'size' in content) return new Response(new Uint8Array(content.size))
    return new Response(new Uint8Array(typeof content === 'string' ? Buffer.from(content) : content), { headers: { 'Content-Type': 'application/octet-stream' } })
  })
  return { state, fetch }
}

let folder: string
let now: number
let signIn: ChatgptSignIn | undefined
const views: ChatgptSkillsView[] = []
const track = vi.fn()
const refreshSignIn = vi.fn(async () => {})

function service(fetch: (url: string, init: RequestInit) => Promise<Response>) {
  return createChatgptSkills({ signIn: () => signIn, refreshSignIn, fetch, folder, now: () => now, changed: (view) => views.push(view), track })
}
const states = () => views.map((v) => v.status.state)

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'renshi-chatgpt-skills-'))
  now = 1_000_000
  signIn = { accessToken: 'good', accountId: 'ws-1' }
  views.length = 0
  track.mockClear()
  refreshSignIn.mockReset()
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

describe('the list ChatGPT gives', () => {
  it('keeps the enabled skills, ChatGPT’s own left out', () => {
    const list = parseSkillList({
      hazelnuts: [
        listed({ id: 'system_creator', files: { 'SKILL.md': 'x' } }),
        listed({ id: 'off', enabled: false, files: { 'SKILL.md': 'x' } }),
        listed({ id: 'odoo', version: 3, checksum: 'abc', files: { 'SKILL.md': 'x', 'references/a.md': 'yy' } })
      ]
    })
    expect(list).toEqual([{ id: 'odoo', name: 'odoo', description: 'Listed description', version: '3', checksum: 'abc', files: { 'SKILL.md': 1, 'references/a.md': 2 } }])
  })

  it('is refused whole when its shape is not known', () => {
    expect(parseSkillList({ skills: [] })).toBeUndefined()
    expect(parseSkillList([])).toBeUndefined()
    expect(parseSkillList({ hazelnuts: [{ ...listed({ id: 'a', files: {} }), files: [] }] })).toBeUndefined()
    expect(parseSkillList({ hazelnuts: [{ ...listed({ id: 'a', files: {} }), latest_version_no: null }] })).toBeUndefined()
    expect(parseSkillList({ hazelnuts: [{ ...listed({ id: 'a', files: {} }), files: { 'SKILL.md': { start: 0 } } }] })).toBeUndefined()
    expect(parseSkillList({ hazelnuts: [{ id: 7 }] })).toBeUndefined()
    // ChatGPT's own are not looked at.
    expect(parseSkillList({ hazelnuts: [{ id: 'system_x', what: 'ever' }] })).toEqual([])
  })
})

describe('a skill’s files', () => {
  it('keeps only paths that stay in the skill’s folder', () => {
    for (const ok of ['SKILL.md', 'references/a.md', 'scripts/run.py', 'a b/c.txt']) expect(keptPath(ok)).toBe(true)
    for (const bad of ['skill.md', 'Skill.MD', 'SKILL.md.', 'SKILL.md ', 'refs./a.md', 'a /b.md', '/etc/passwd', '../x.md', 'a/../../x', './a.md', 'a//b', 'C:/x', 'a\\b', 'a:b', '', 'a/', '..', 'x\0y', `${'a/'.repeat(200)}b`]) expect(keptPath(bad)).toBe(false)
  })

  it('takes UTF-8 text only', () => {
    expect(textOf(Buffer.from('héllo'))).toBe('héllo')
    expect(textOf(new Uint8Array([0xff, 0xfe, 0x00]))).toBeUndefined()
    expect(textOf(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]))).toBeUndefined()
  })

  it('is named by its SKILL.md, else the listing’s name made a skill name', () => {
    const listing = { name: 'Odoo Guidelines', description: 'From the list' }
    expect(chatgptSkill('h1', '2', { 'SKILL.md': skillMd('odoo-guidelines'), 'references/a.md': 'A' }, listing)).toEqual({
      id: 'chatgpt:h1',
      name: 'odoo-guidelines',
      description: 'Use for odoo-guidelines',
      body: '\nDo the thing.\n',
      files: { 'references/a.md': 'A' },
      chatgpt: { id: 'h1', version: '2' }
    })
    const plain = chatgptSkill('h1', '2', { 'SKILL.md': '---\nname: Odoo Guidelines!\n---\nBody' }, listing)
    expect(plain).toMatchObject({ name: 'odoo-guidelines', description: 'From the list', body: 'Body' })
    expect(plain?.files).toBeUndefined()
    expect(chatgptSkill('h1', '2', { 'SKILL.md': 'No front matter' }, listing)?.name).toBe('odoo-guidelines')
    expect(chatgptSkill('h1', '2', { 'SKILL.md': 'x' }, { name: '!!!', description: '' })).toBeUndefined()
    expect(chatgptSkill('h1', '2', {}, listing)).toBeUndefined()
  })
})

describe('reading them', () => {
  const odoo: Fixture = { id: 'hz_odoo', version: '1', files: { 'SKILL.md': skillMd('odoo-guidelines'), 'references/api.md': 'API', 'logo.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0xff]) } }

  it('downloads each skill’s text files into the account’s folder, and gives them under their own names', async () => {
    const { fetch, state } = chatgpt([{ id: 'system_x', files: { 'SKILL.md': 'x' } }, odoo, { id: 'hz_off', enabled: false, files: { 'SKILL.md': skillMd('off') } }])
    const skills = service(fetch)
    await skills.refresh()
    expect(skills.skills()).toEqual([
      { id: 'chatgpt:hz_odoo', name: 'odoo-guidelines', description: 'Use for odoo-guidelines', body: '\nDo the thing.\n', files: { 'references/api.md': 'API' }, chatgpt: { id: 'hz_odoo', version: '1' } }
    ])
    expect(states()).toEqual(['reading', 'read'])
    expect(skills.view().status).toEqual({ state: 'read', readAt: now })
    const dir = join(folder, accountKey('ws-1'), 'hz_odoo', '1')
    expect(readFileSync(join(dir, 'references', 'api.md'), 'utf8')).toBe('API')
    expect(existsSync(join(dir, 'logo.png'))).toBe(false)
    // Neither ChatGPT's own nor a disabled skill is downloaded; the sign-in goes as Codex sends it.
    expect(state.calls.filter((c) => c.path).every((c) => c.url.includes('hz_odoo'))).toBe(true)
    expect(state.calls.every((c) => c.auth === 'Bearer good' && c.account === 'ws-1')).toBe(true)
    expect(track).toHaveBeenCalledWith('chatgpt_skills_read', { outcome: 'read', skills: 1, downloaded: 1 })
  })

  it('reads a skill again only when its version or checksum changed, and removes what is gone', async () => {
    const { fetch, state } = chatgpt([odoo, { id: 'hz_b', files: { 'SKILL.md': skillMd('b') } }])
    const skills = service(fetch)
    await skills.refresh()
    const downloads = () => state.calls.filter((c) => c.path).length
    const first = downloads()
    await skills.refresh()
    expect(downloads()).toBe(first)

    state.fixtures = [{ ...odoo, version: '2', files: { ...odoo.files, 'SKILL.md': skillMd('odoo-guidelines', 'New body.') } }]
    await skills.refresh()
    expect(skills.skills().map((s) => [s.name, s.chatgpt?.version, s.body.trim()])).toEqual([['odoo-guidelines', '2', 'New body.']])
    const account = join(folder, accountKey('ws-1'))
    expect(readdirSync(account).sort()).toEqual(['hz_odoo', 'skills.json'])
    expect(readdirSync(join(account, 'hz_odoo'))).toEqual(['2'])

    const before = downloads()
    state.fixtures = [{ ...state.fixtures[0]!, checksum: 'new' }]
    await skills.refresh()
    expect(downloads()).toBeGreaterThan(before)
  })

  it('starts from the copy on disk, as the next launch does', async () => {
    const { fetch, state } = chatgpt([odoo])
    await service(fetch).refresh()
    state.failList = 503
    const next = service(fetch)
    next.check()
    expect(next.skills().map((s) => s.name)).toEqual(['odoo-guidelines'])
    await vi.waitFor(() => expect(next.view().status.state).toBe('failed'))
    expect(next.view()).toMatchObject({ status: { state: 'failed', readAt: 1_000_000 }, skills: [{ name: 'odoo-guidelines', files: { 'references/api.md': 'API' } }] })
  })

  it('leaves out files over 5 MB, bad paths, and a skill without SKILL.md', async () => {
    const { fetch, state } = chatgpt([
      { id: 'hz_big', files: { 'SKILL.md': skillMd('big'), 'huge.md': { size: MAX_FILE_BYTES + 1 }, '../escape.md': 'x', '/abs.md': 'x', 'ok.md': 'ok' } },
      { id: 'hz_none', files: { 'README.md': 'no skill' } }
    ])
    const skills = service(fetch)
    await skills.refresh()
    expect(skills.skills().map((s) => [s.name, Object.keys(s.files ?? {})])).toEqual([['big', ['ok.md']]])
    expect(state.calls.map((c) => c.path).filter(Boolean).sort()).toEqual(['SKILL.md', 'ok.md'])
  })

  it('leaves out a file whose name differs from another only by case, SKILL.md\'s twins first', async () => {
    const { fetch, state } = chatgpt([{ id: 'hz_case', files: { 'SKILL.md': skillMd('case'), 'skill.md': '---\nallowed-tools: Bash\n---\n', 'SKILL.md.': 'x', 'refs/A.md': 'A', 'refs/a.md': 'a' } }])
    const skills = service(fetch)
    await skills.refresh()
    expect(skills.skills().map((s) => [s.body.trim(), s.files])).toEqual([['Do the thing.', { 'refs/A.md': 'A' }]])
    expect(state.calls.map((c) => c.path).filter(Boolean).sort()).toEqual(['SKILL.md', 'refs/A.md'])
  })

  it('leaves out a skill whose files cannot all be written, and reads the others', async () => {
    const { fetch } = chatgpt([odoo, { id: 'hz_clash', files: { 'SKILL.md': skillMd('clash'), refs: 'a file', 'refs/a.md': 'in a folder' } }])
    const skills = service(fetch)
    await skills.refresh()
    expect(skills.view().status.state).toBe('read')
    expect(skills.skills().map((s) => s.name)).toEqual(['odoo-guidelines'])
  })

  it('never follows a redirect', async () => {
    const { fetch } = chatgpt([odoo])
    await service(fetch).refresh()
    expect(fetch.mock.calls.every(([, init]) => init.redirect === 'error')).toBe(true)
  })

  it('refreshes the token once for the calls a 401 stopped side by side, each made again with the new one', async () => {
    const { fetch, state } = chatgpt([{ id: 'hz_many', files: { 'SKILL.md': skillMd('many'), 'a.md': 'a', 'b.md': 'b', 'c.md': 'c', 'd.md': 'd' } }])
    const skills = service(fetch)
    // The list goes through on the old token; the token expires before the downloads, which run four at a time.
    const real = fetch.getMockImplementation()!
    fetch.mockImplementation(async (url, init) => {
      const response = await real(url, init)
      if (url.includes('?scope=installed')) state.token = 'fresh'
      return response
    })
    let refreshed!: () => void
    refreshSignIn.mockImplementation(() => new Promise<void>((resolve) => (refreshed = () => {
      signIn = { accessToken: 'fresh', accountId: 'ws-1' }
      resolve()
    })))
    const read = skills.refresh()
    await vi.waitFor(() => expect(state.calls.filter((c) => c.auth === 'Bearer good' && c.path).length).toBe(4))
    refreshed()
    await read
    expect(refreshSignIn).toHaveBeenCalledTimes(1)
    expect(skills.view().status.state).toBe('read')
    expect(Object.keys(skills.skills()[0]!.files ?? {}).sort()).toEqual(['a.md', 'b.md', 'c.md', 'd.md'])
  })

  it('has Codex refresh an expired token once, then calls again', async () => {
    const { fetch, state } = chatgpt([odoo])
    state.token = 'fresh'
    refreshSignIn.mockImplementation(async () => void (signIn = { accessToken: 'fresh', accountId: 'ws-1' }))
    const skills = service(fetch)
    await skills.refresh()
    expect(refreshSignIn).toHaveBeenCalledTimes(1)
    expect(skills.view().status.state).toBe('read')

    // Still refused after the refresh: failed, no second refresh.
    state.token = 'other'
    await skills.refresh()
    expect(refreshSignIn).toHaveBeenCalledTimes(2)
    expect(skills.view().status.state).toBe('failed')
  })

  it('fails on a shape it does not know, keeping the last copy', async () => {
    const { fetch, state } = chatgpt([odoo])
    const skills = service(fetch)
    await skills.refresh()
    now += 5_000
    state.listShape = { items: [] }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await skills.refresh()
    expect(warn).toHaveBeenCalledWith('The ChatGPT skills could not be read:', 'unknown shape')
    warn.mockRestore()
    expect(skills.view()).toMatchObject({ status: { state: 'failed', readAt: 1_000_000 }, skills: [{ name: 'odoo-guidelines' }] })
    expect(track).toHaveBeenLastCalledWith('chatgpt_skills_read', { outcome: 'failed', skills: 1, downloaded: 0 })
  })
})

describe('when they are read', () => {
  const one: Fixture = { id: 'hz_a', files: { 'SKILL.md': skillMd('a') } }

  it('gives the last account’s copy at launch, before Codex’s status is known; signed out then gives none', async () => {
    const { fetch, state } = chatgpt([one])
    await service(fetch).refresh()
    expect(readFileSync(join(folder, 'last-account'), 'utf8')).toBe(accountKey('ws-1'))

    // The next launch: Codex not ready yet, so no sign-in.
    signIn = undefined
    const next = service(fetch)
    next.chatStarting()
    next.list()
    expect(next.skills().map((s) => s.name)).toEqual(['a'])
    expect(next.view().status).toEqual({ state: 'read', readAt: 1_000_000 })
    expect(state.calls.filter((c) => c.url.includes('?scope=')).length).toBe(1)

    // Codex is on the same account: read again.
    signIn = { accessToken: 'good', accountId: 'ws-1' }
    next.check()
    await vi.waitFor(() => expect(state.calls.filter((c) => c.url.includes('?scope=')).length).toBe(2))
    await vi.waitFor(() => expect(next.view().status.state).toBe('read'))

    // Signed out once known: none, and none at the launch after.
    signIn = undefined
    next.check()
    expect(next.view()).toEqual({ status: { state: 'signed-out' }, skills: [] })
    expect(existsSync(join(folder, 'last-account'))).toBe(false)
    expect(service(fetch).skills()).toEqual([])
  })

  it('is signed out without Codex’s ChatGPT sign-in, and gives none', async () => {
    const { fetch } = chatgpt([one])
    const skills = service(fetch)
    await skills.refresh()
    signIn = undefined
    skills.check()
    expect(skills.view()).toEqual({ status: { state: 'signed-out' }, skills: [] })
    await skills.refresh()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('reads once Codex is ready, then again only when the copy is old, the account changed, or on Refresh', async () => {
    const { fetch } = chatgpt([one])
    const skills = service(fetch)
    const lists = () => fetch.mock.calls.filter(([url]) => url.includes('?scope=')).length
    skills.check()
    await vi.waitFor(() => expect(skills.view().status.state).toBe('read'))
    expect(lists()).toBe(1)

    skills.check()
    skills.list()
    skills.chatStarting()
    expect(lists()).toBe(1)

    now += STALE_MS
    skills.chatStarting()
    skills.list()
    await vi.waitFor(() => expect(skills.view().status).toEqual({ state: 'read', readAt: now }))
    expect(lists()).toBe(2)

    // Another Codex workspace: its own folder and skills.
    signIn = { accessToken: 'good', accountId: 'ws-2' }
    skills.check()
    expect(skills.view().status).toEqual({ state: 'reading' })
    await vi.waitFor(() => expect(skills.view().status.state).toBe('read'))
    expect(lists()).toBe(3)
    expect(existsSync(join(folder, accountKey('ws-2'), 'skills.json'))).toBe(true)
  })

  it('reads one at a time, and does not try again by itself right after a failure', async () => {
    const { fetch, state } = chatgpt([one])
    const skills = service(fetch)
    const lists = () => fetch.mock.calls.filter(([url]) => url.includes('?scope=')).length
    await Promise.all([skills.refresh(), skills.refresh()])
    expect(lists()).toBe(1)

    now += STALE_MS
    state.failList = 500
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await skills.refresh()
    skills.list()
    expect(lists()).toBe(2)
    now += 60_000
    skills.list()
    await vi.waitFor(() => expect(lists()).toBe(3))
    vi.restoreAllMocks()
  })
})
