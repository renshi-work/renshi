import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const listed = vi.hoisted(() => ({ sessions: [] as Array<{ id: string; title: string; project: string; folder?: string }> }))
// Renshi gives `sessions()` to the app's program; the one Testing of the process is not needed for the choices.
vi.mock('@renshi/server', () => ({ sessions: () => listed.sessions, tool: <Def>(def: Def) => def }))
vi.mock('./instance', () => ({ testing: () => ({}) }))
const { settingChoices } = await import('./server')

const root = mkdtempSync(join(tmpdir(), 'testing-choices-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
const touch = (path: string) => {
  mkdirSync(join(root, path, '..'), { recursive: true })
  writeFileSync(join(root, path), '')
}

describe('the setting config', () => {
  it("offers a config that only a session's own folder has, five folders down (the project folder on a branch without it)", () => {
    const project = join(root, 'shop')
    mkdirSync(project, { recursive: true })
    touch('copies/contract-advisor/envs/dev_aws/mygenie/tests/e2e/playwright.config.ts')
    touch('copies/other-project/playwright.config.ts')
    listed.sessions = [
      { id: 's1', title: 'Contract advisor', project, folder: join(root, 'copies', 'contract-advisor') },
      { id: 's2', title: 'Elsewhere', project: '/another', folder: join(root, 'copies', 'other-project') },
      { id: 's3', title: 'In the project folder', project, folder: project }
    ]
    expect(settingChoices('config', project)).toEqual([{ value: 'envs/dev_aws/mygenie/tests/e2e/playwright.config.ts' }])
    expect(settingChoices('config')).toEqual([])
    expect(settingChoices('other', project)).toEqual([])
  })
})
