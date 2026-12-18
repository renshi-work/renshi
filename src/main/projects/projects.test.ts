import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const userData = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({ app: { getPath: () => userData.dir, getVersion: () => '0', isPackaged: false } }))
userData.dir = mkdtempSync(join(tmpdir(), 'renshi-projects-'))

const { addProject, forgetProject, getProject, listProjects, noticeRepository } = await import('./projects')

describe('projects.json that cannot be read', () => {
  it('reads as no projects, is kept aside, and the next save leaves the copy alone', () => {
    writeFileSync(join(userData.dir, 'projects.json'), '[{"path": "/work/shop",')
    expect(listProjects()).toEqual([])
    const [copy] = readdirSync(userData.dir).filter((f) => f.startsWith('projects.json.corrupt-'))
    expect(copy).toBeDefined()

    forgetProject('/work/other')
    expect(JSON.parse(readFileSync(join(userData.dir, 'projects.json'), 'utf8'))).toEqual([])
    expect(readFileSync(join(userData.dir, copy!), 'utf8')).toBe('[{"path": "/work/shop",')
  })
})

describe('a folder that becomes a Git repository', () => {
  it('is one from the next look, at most once a minute; never the other way', async () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'renshi-folder-')))
    const { path } = await addProject(folder)
    expect(getProject(path)?.git).toBe(false)
    await noticeRepository(path, 0)
    expect(getProject(path)?.git).toBe(false)
    execFileSync('git', ['init', '-q'], { cwd: folder })
    await noticeRepository(path, 30_000)
    expect(getProject(path)?.git).toBe(false)
    await noticeRepository(path, 61_000)
    expect(getProject(path)?.git).toBe(true)
  })
})
