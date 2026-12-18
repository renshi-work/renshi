import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { ArtifactRef } from '../shared'
import { SessionAgentArtifacts, type AgentArtifactsHost } from './session-artifacts'

const CHAT = 'chat-1' as ChatId

describe('SessionAgentArtifacts', () => {
  let cwd: string
  let files: string
  let refs: ArtifactRef[]
  let attached: string[]
  let sent: Set<string>
  let chats: ChatId[]
  let host: AgentArtifactsHost
  let artifacts: SessionAgentArtifacts

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'renshi-session-artifacts-'))
    files = join(cwd, '.renshi')
    mkdirSync(join(files, 'artifacts', 'suite'), { recursive: true })
    writeFileSync(join(files, 'artifacts', 'plan.md'), '# Plan\n')
    writeFileSync(join(files, 'artifacts', 'suite', 'a.spec.ts'), 'test()')
    refs = []
    attached = []
    sent = new Set()
    chats = [CHAT]
    host = {
      sessionId: 's1',
      data: { agentArtifacts: [], comments: [] },
      cwd: () => cwd,
      filesDir: () => files,
      ensureFilesDir: () => mkdirSync(files, { recursive: true }),
      unsavedDir: join(cwd, 'unsaved'),
      attachables: {
        list: () => refs,
        add: (ref, chatId) => {
          refs.push(ref)
          if (chatId) attached.push(ref.id)
        },
        changed: vi.fn(),
        attachedTo: () => attached.flatMap((id) => refs.filter((r) => r.id === id)),
        wasSent: (ref) => sent.has(ref.id),
        delete: vi.fn((id: string) => (refs = refs.filter((r) => r.id !== id))),
        folder: (_kind, id) => {
          const dir = join(files, 'artifact-refs', id)
          mkdirSync(dir, { recursive: true })
          return dir
        }
      },
      events: { changed: vi.fn(), show: vi.fn() },
      save: vi.fn(),
      created: vi.fn(),
      chatIds: () => chats
    }
    artifacts = new SessionAgentArtifacts(host)
    artifacts.start()
  })
  afterEach(() => {
    artifacts.dispose()
    rmSync(cwd, { recursive: true, force: true })
  })

  const plan = () => host.data.agentArtifacts.find((a) => a.path === 'plan.md')!
  const suite = () => host.data.agentArtifacts.find((a) => a.path === 'suite')!

  it('touches nothing on disk until the session is shown or a message goes out', () => {
    const elsewhere = mkdtempSync(join(tmpdir(), 'renshi-session-artifacts-lazy-'))
    const lazy = new SessionAgentArtifacts({ ...host, data: { agentArtifacts: [], comments: [] }, cwd: () => elsewhere, filesDir: () => join(elsewhere, '.renshi') })
    try {
      expect(existsSync(join(elsewhere, '.renshi'))).toBe(false)
      lazy.beforeSend(CHAT, [])
      expect(existsSync(join(elsewhere, '.renshi', 'artifacts'))).toBe(true)
    } finally {
      lazy.dispose()
      rmSync(elsewhere, { recursive: true, force: true })
    }
  })

  it('scans the folder once started and sends the artifacts and comments on each change, saved first', () => {
    expect(host.data.agentArtifacts.map((a) => a.path).sort()).toEqual(['plan.md', 'suite'])
    expect(host.save).toHaveBeenCalled()
    expect(host.events.changed).toHaveBeenLastCalledWith({ sessionId: 's1', agentArtifacts: host.data.agentArtifacts, comments: [] })
  })

  it("attaches an artifact once per message, and a folder artifact's file as its own chip", () => {
    const ref = artifacts.attach(CHAT, plan().id)
    expect(ref).toMatchObject({ kind: 'artifact-ref', artifactId: plan().id, title: 'Plan', type: 'document', capturedIn: CHAT, comments: [] })
    expect(JSON.parse(readFileSync(join(ref.dir, 'ref.json'), 'utf8')).id).toBe(ref.id)
    expect(artifacts.attach(CHAT, plan().id)).toBe(ref)

    const part = artifacts.attach(CHAT, suite().id, 'a.spec.ts')
    expect(part).toMatchObject({ file: 'a.spec.ts', fileType: 'file', folder: 'Suite', title: 'a.spec.ts', path: join(files, 'artifacts', 'suite', 'a.spec.ts') })
    expect(() => artifacts.attach(CHAT, suite().id, '../plan.md')).toThrow('That file is not part of the artifact.')
    expect(() => artifacts.attach(CHAT, plan().id, 'x.md')).toThrow('Only a folder artifact has files to attach.')
  })

  it("fills the chips going out with the artifact's title and open comments, which are then sent", () => {
    const { comment, ref } = artifacts.addComment(CHAT, plan().id, { file: '', anchor: { type: 'file' }, body: 'More cases' })
    artifacts.store.rename(plan().id, 'Checkout plan')
    artifacts.beforeSend(CHAT, [ref])
    expect(ref.title).toBe('Checkout plan')
    expect(ref.comments).toEqual([{ id: comment.id, file: '', anchor: { type: 'file' }, body: 'More cases', replies: [] }])
    expect(comment).toMatchObject({ status: 'sent', sentIn: CHAT })
    expect(JSON.parse(readFileSync(join(ref.dir, 'ref.json'), 'utf8')).title).toBe('Checkout plan')
  })

  it('deletes the artifact and its chips that were not sent', () => {
    const kept = artifacts.attach(CHAT, plan().id)
    sent.add(kept.id)
    attached = []
    const unsent = artifacts.attach(CHAT, plan().id)
    artifacts.delete(plan().id)
    expect(existsSync(join(files, 'artifacts', 'plan.md'))).toBe(false)
    expect(host.attachables.delete).toHaveBeenCalledWith(unsent.id)
    expect(refs).toEqual([kept])
  })

  describe('a rename inside a folder artifact', () => {
    beforeEach(() => {
      mkdirSync(join(files, 'artifacts', 'suite', 'cases'), { recursive: true })
      writeFileSync(join(files, 'artifacts', 'suite', 'cases', 'login.md'), '# Login\n')
      artifacts.store.turnEnded()
    })
    const at = (...rel: string[]) => join(files, 'artifacts', 'suite', ...rel)

    it('rewrites the chips not sent yet, to the file and under the folder; a sent one stays as it went', () => {
      const old = artifacts.attach(CHAT, suite().id, 'a.spec.ts')
      sent.add(old.id)
      attached = []
      const file = artifacts.attach(CHAT, suite().id, 'a.spec.ts')
      const under = artifacts.attach(CHAT, suite().id, 'cases/login.md')
      const folder = artifacts.attach(CHAT, suite().id, 'cases')
      vi.mocked(host.attachables.changed).mockClear()

      expect(artifacts.renameEntry(suite().id, 'a.spec.ts', 'checkout.spec.ts')).toEqual({ file: 'checkout.spec.ts', folder: false })
      expect(file).toMatchObject({ file: 'checkout.spec.ts', title: 'checkout.spec.ts', path: at('checkout.spec.ts') })
      expect(JSON.parse(readFileSync(join(file.dir, 'ref.json'), 'utf8')).file).toBe('checkout.spec.ts')
      expect(old).toMatchObject({ file: 'a.spec.ts', title: 'a.spec.ts', path: at('a.spec.ts') })
      expect(host.attachables.changed).toHaveBeenCalledTimes(1)

      expect(artifacts.renameEntry(suite().id, 'cases', 'scenarios')).toEqual({ file: 'scenarios', folder: true })
      expect(under).toMatchObject({ file: 'scenarios/login.md', title: 'login.md', path: at('scenarios', 'login.md') })
      expect(folder).toMatchObject({ file: 'scenarios', title: 'scenarios', path: at('scenarios') })
    })

    it('tells each chat of the session then, once, with its next message; a later chat is not told', () => {
      const other = 'chat-2' as ChatId
      chats = [CHAT, other]
      artifacts.renameEntry(suite().id, 'a.spec.ts', 'b.spec.ts')
      chats = [CHAT, other, 'chat-3' as ChatId]
      artifacts.renameEntry(suite().id, 'cases', 'scenarios')
      const line = (from: string, to: string) => `The user renamed .renshi/artifacts/suite/${from} to .renshi/artifacts/suite/${to}.`
      expect(artifacts.note(CHAT)).toBe(`${line('a.spec.ts', 'b.spec.ts')}\n${line('cases', 'scenarios')}`)
      expect(artifacts.note(CHAT)).toBeUndefined()
      expect(artifacts.note('chat-3' as ChatId)).toBe(line('cases', 'scenarios'))
      expect(artifacts.note('chat-4' as ChatId)).toBeUndefined()
      expect(artifacts.note(other)).toBe(`${line('a.spec.ts', 'b.spec.ts')}\n${line('cases', 'scenarios')}`)
      expect(artifacts.note(other)).toBeUndefined()
    })

    it('tells nobody when the rename is refused', () => {
      expect(() => artifacts.renameEntry(suite().id, 'a.spec.ts', 'cases')).toThrow('A folder named cases already exists.')
      expect(artifacts.note(CHAT)).toBeUndefined()
    })
  })

  it('shows an artifact in the Artifacts tab, at a page of its app', () => {
    artifacts.show('a1', '/issues')
    expect(host.events.show).toHaveBeenCalledWith({ sessionId: 's1', artifactId: 'a1', path: '/issues' })
  })

  it('imports a folder as a folder artifact, without node_modules nor .git', () => {
    const from = join(cwd, 'app')
    mkdirSync(join(from, 'node_modules', 'x'), { recursive: true })
    mkdirSync(join(from, '.git'), { recursive: true })
    writeFileSync(join(from, 'app.tsx'), 'export default 1')
    const id = artifacts.importFolder(from, 'Linear', 'Linear')
    const dir = artifacts.store.folderOf(id)
    expect(existsSync(join(dir, 'app.tsx'))).toBe(true)
    expect(existsSync(join(dir, 'node_modules'))).toBe(false)
    expect(existsSync(join(dir, '.git'))).toBe(false)
  })
})
