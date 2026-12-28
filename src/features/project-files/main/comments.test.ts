import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatId } from '../../../shared/core/ids'
import type { CommentAnchor } from '../../files/shared'
import { commentCounts, type FileRef, type ProjectFileComment } from '../shared'
import { fileRefPrompt } from './agent-text'
import { projectFilesHandlers } from './handlers'
import { SessionProjectFiles, type ProjectFilesHost } from './slice'

const chat = 'c1' as ChatId
const other = 'c2' as ChatId
const LINE: CommentAnchor = { type: 'line', line: 1, text: 'pay(order)' }

describe('comments on the project\'s files', () => {
  let root: string
  let cwd: string
  let refs: FileRef[]
  let drafts: Record<string, string[]>
  let host: ProjectFilesHost
  let files: SessionProjectFiles
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'renshi-file-comments-'))
    cwd = join(root, 'shop')
    mkdirSync(join(cwd, 'src'), { recursive: true })
    writeFileSync(join(cwd, 'src', 'pay.ts'), 'pay(order)\n')
    writeFileSync(join(cwd, 'README.md'), '# Shop\n')
    refs = []
    drafts = { [chat]: [], [other]: [] }
    host = {
      sessionId: 's1',
      draft: () => false,
      data: { fileComments: [] },
      attachables: {
        list: () => refs,
        add: (ref, chatId) => {
          refs.push(ref)
          if (chatId) drafts[chatId].push(ref.id)
        },
        changed: vi.fn(),
        attachedTo: (chatId) => drafts[chatId].flatMap((id) => refs.filter((r) => r.id === id)),
        folder: (_kind, id) => {
          const dir = join(root, 'file-refs', id)
          mkdirSync(dir, { recursive: true })
          return dir
        }
      },
      cwd: () => cwd,
      appRepository: () => undefined,
      agentWorking: () => false,
      unsavedDir: join(root, 'unsaved'),
      edited: () => {},
      events: { fileChanged: () => {}, commentsChanged: vi.fn() },
      save: vi.fn()
    }
    files = new SessionProjectFiles(host)
  })
  afterEach(() => {
    files.dispose()
    rmSync(root, { recursive: true, force: true })
  })

  const comments = () => host.data.fileComments
  const add = (path = 'src/pay.ts', body = 'Why twice?', to: ChatId | null = chat) => files.addComment(to, path, { anchor: LINE, body })
  /** The chat's message goes out, as the session sends it: what the agent and the transcript get. */
  const send = (chatId = chat) => {
    const message = drafts[chatId].splice(0).map((id) => refs.find((r) => r.id === id)!)
    files.beforeSend(chatId, message)
    return message
  }

  it('is kept by path, saved and told, with the file attached once to the chosen chat\'s next message', () => {
    const { comment, ref } = add('./src//pay.ts', '  Why twice?  ')
    expect(comment).toMatchObject({ path: 'src/pay.ts', anchor: LINE, body: 'Why twice?', status: 'open', replies: [] })
    expect(comment.id).toMatch(/^c-[0-9a-f]{8}$/)
    expect(host.save).toHaveBeenCalledOnce()
    expect(host.events.commentsChanged).toHaveBeenCalledWith({ sessionId: 's1', comments: [comment] })
    expect(ref).toMatchObject({ kind: 'file-ref', file: 'src/pay.ts', path: join(cwd, 'src', 'pay.ts'), capturedIn: chat })
    expect(add().ref).toBe(ref)
    expect(drafts[chat]).toEqual([ref.id])
    // Nothing is written in the project.
    expect(readdirSync(cwd).sort()).toEqual(['README.md', 'src'])
  })

  it('with "New chat", attaches the file nowhere: the chat made for it adopts it', () => {
    const { ref } = add('src/pay.ts', 'x', null)
    expect(ref).not.toHaveProperty('capturedIn')
    expect(drafts).toEqual({ [chat]: [], [other]: [] })
    expect(refs).toEqual([ref])
  })

  it('refuses a path that leaves the folder, a folder, git\'s and Renshi\'s own files, a file that is gone and an empty comment, keeping nothing', () => {
    mkdirSync(join(cwd, '.git'))
    writeFileSync(join(cwd, '.git', 'config'), '')
    writeFileSync(join(root, 'elsewhere.ts'), '')
    expect(() => add('../elsewhere.ts')).toThrow('That path is outside the session folder.')
    expect(() => add(join(root, 'elsewhere.ts'))).toThrow('That path is outside the session folder.')
    expect(() => add('src')).toThrow('Only a file of the folder takes comments.')
    expect(() => add('')).toThrow('Only a file of the folder takes comments.')
    expect(() => add('.git/config')).toThrow('belongs to git or to Renshi')
    expect(() => add('src/gone.ts')).toThrow('That file is no longer in the folder.')
    expect(() => add('src/pay.ts', ' ')).toThrow('The comment is empty.')
    expect(comments()).toEqual([])
    expect(refs).toEqual([])
  })

  it('goes out with the file, then is sent; the next message carries the file alone', () => {
    const { comment } = add()
    const [sent] = send()
    expect(sent).toMatchObject({ file: 'src/pay.ts', comments: [{ id: comment.id, anchor: LINE, body: 'Why twice?', replies: [] }] })
    expect(sent).not.toHaveProperty('gone')
    expect(comment).toMatchObject({ status: 'sent', sentIn: chat })
    files.attach(chat, join(cwd, 'src', 'pay.ts'))
    expect(send()[0]).not.toHaveProperty('comments')
  })

  it('a sent file attached again carries only what is open by then, and the first message stays as it went', () => {
    const { comment, ref } = add()
    const [first] = send()
    files.comments.threads.reply(comment.id, 'Once is enough', 'user')
    drafts[chat].push(ref.id)
    const [second] = send()
    expect(first.comments![0].replies).toEqual([])
    expect(second.comments![0].replies.map((r) => r.body)).toEqual(['Once is enough'])
    // The one the session keeps holds none: the composer counts the open ones.
    expect(ref).not.toHaveProperty('comments')
  })

  it('goes with whichever chat sends the file first, only with that file', () => {
    add('src/pay.ts', 'one')
    add('src/pay.ts', 'two', other)
    const readme = add('README.md', 'three').comment
    const [pay] = send(other)
    expect(pay.comments!.map((c) => c.body)).toEqual(['one', 'two'])
    const [again, doc] = send(chat)
    expect(again).not.toHaveProperty('comments')
    expect(doc.comments!.map((c) => c.id)).toEqual([readme.id])
    expect(comments().map((c) => c.sentIn)).toEqual([other, other, chat])
  })

  it('is answered by the agent and resolved, reopened, edited and deleted by the user, as on an artifact', async () => {
    const track = vi.fn()
    const elsewhere = {} as SessionProjectFiles
    const handlers = projectFilesHandlers({
      files: () => files,
      chatFiles: (id) => (id === 'c9' ? elsewhere : files),
      openPath: async () => '',
      showInFolder: () => {},
      trash: async () => {},
      writeClipboardFiles: async () => {},
      fileManager: 'Finder', webGet: async () => null,
      captureTarget: () => 'on_screen',
      track
    })
    const { comment } = await handlers.addComment('s1', chat, 'src/pay.ts', { anchor: LINE, body: 'Why twice?' })
    expect(track).toHaveBeenCalledWith('file_comment_added', { target: 'on_screen' })
    await expect(handlers.addComment('s1', 'c9' as ChatId, 'src/pay.ts', { anchor: LINE, body: 'x' })).rejects.toThrow('That chat is in another session.')
    send()
    files.comments.reply(comment.id, 'Once now.')
    expect(comment).toMatchObject({ status: 'sent', replies: [{ author: 'agent', body: 'Once now.' }] })
    await handlers.updateComment('s1', comment.id, { status: 'resolved' })
    expect(comment).toMatchObject({ status: 'resolved', resolvedBy: 'user' })
    await handlers.updateComment('s1', comment.id, { status: 'sent' })
    expect(comment).toMatchObject({ status: 'sent', resolvedBy: undefined, resolvedAt: undefined })
    await handlers.reply('s1', comment.id, 'And the refund?')
    expect(comment).toMatchObject({ status: 'open', replies: [{ author: 'agent' }, { author: 'user' }] })
    await handlers.updateComment('s1', comment.id, { outdated: true, anchor: { type: 'line', line: 3, text: 'pay(order)' } })
    expect(comment).toMatchObject({ outdated: true, anchor: { line: 3 } })
    // An anchor of another type is not the same comment.
    await handlers.updateComment('s1', comment.id, { anchor: { type: 'text', quote: 'pay', prefix: '', suffix: '' } })
    expect(comment.anchor.type).toBe('line')
    expect(await handlers.comments('s1')).toEqual([comment])
    await handlers.deleteComment('s1', comment.id)
    expect(await handlers.comments('s1')).toEqual([])
    expect(host.events.commentsChanged).toHaveBeenLastCalledWith({ sessionId: 's1', comments: [] })
    await expect(handlers.reply('s1', comment.id, 'x')).rejects.toThrow(`No comment ${comment.id}.`)
  })

  it('stays with the path when its file is renamed, and goes out saying the file is not there', () => {
    const { comment } = add()
    renameSync(join(cwd, 'src', 'pay.ts'), join(cwd, 'src', 'checkout.ts'))
    expect(files.comments.located()).toEqual([{ comment, path: join(cwd, 'src', 'pay.ts'), gone: true }])
    const [sent] = send()
    expect(sent).toMatchObject({ gone: true, comments: [{ id: comment.id }] })
    expect(fileRefPrompt(sent)).toContain('It is not there now')
    // Back on its branch: the same comments, on the same file.
    renameSync(join(cwd, 'src', 'checkout.ts'), join(cwd, 'src', 'pay.ts'))
    expect(files.comments.located('src/pay.ts')).toEqual([{ comment, path: join(cwd, 'src', 'pay.ts'), gone: false }])
    expect(readFileSync(join(cwd, 'src', 'pay.ts'), 'utf8')).toBe('pay(order)\n')
  })

  it('gives the agent\'s tools a file\'s comments by either path, and nothing for one it does not know', () => {
    const { comment } = add()
    expect(files.comments.located(join(cwd, 'src', 'pay.ts'))!.map((c) => c.comment)).toEqual([comment])
    expect(files.comments.located('README.md')).toEqual([])
    expect(files.comments.located('src/gone.ts')).toBeUndefined()
    expect(files.comments.located('../elsewhere.ts')).toBeUndefined()
    expect(files.comments.has(comment.id)).toBe(true)
    expect(files.comments.has('c-0')).toBe(false)
  })

  it('counts the unresolved ones per path', () => {
    const { comment } = add()
    send()
    add()
    add('README.md')
    const resolved = add('src/pay.ts', 'done').comment
    files.comments.threads.update(resolved.id, { status: 'resolved' })
    expect(comment.status).toBe('sent')
    expect(Object.fromEntries(commentCounts(comments()))).toEqual({ 'src/pay.ts': { unresolved: 2, unsent: 1 }, 'README.md': { unresolved: 1, unsent: 1 } })
    expect(commentCounts([] as ProjectFileComment[]).size).toBe(0)
  })
})
