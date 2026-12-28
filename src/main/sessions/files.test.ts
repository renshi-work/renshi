import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SessionProjectFiles } from '../../features/project-files/main'
import { projectFileUrl } from '../../renderer/src/lib/artifacts'
import { artifactImage, attachableDir, ensureFilesDir, serveArtifactFile, serveSessionFile } from './files'

/** The renshi-artifact:// protocol over a temporary session: what it serves, and every way out it refuses. */

let root: string
let dir: string
let outside: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'renshi-protocol-'))
  dir = join(root, 'copy', '.renshi', 'sessions', 's1', 'screenshots', 'shot-1')
  mkdirSync(join(dir, 'sub'), { recursive: true })
  writeFileSync(join(dir, 'shot.png'), Buffer.from('0123456789'))
  writeFileSync(join(dir, 'sub', 'frame.png'), 'x')
  writeFileSync(join(dir, 'page.svg'), '<svg/>')
  writeFileSync(join(dir, 'page.html'), '<html/>')
  outside = join(root, 'outside')
  mkdirSync(outside)
  writeFileSync(join(outside, 'secret.png'), 'secret')
  symlinkSync(join(outside, 'secret.png'), join(dir, 'link.png'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const find = (folder: () => string) => (sessionId: string, artifactId: string) => {
  if (sessionId !== 's1' || artifactId !== 'a1') throw new Error('No such artifact.')
  return { dir: folder() }
}

async function get(path: string, headers: Record<string, string> = {}, folder = () => dir) {
  const response = await serveArtifactFile(new Request(`renshi-artifact://file/s1/a1/${path}`, { headers }), find(folder))
  return { status: response.status, headers: response.headers, body: response.body ? Buffer.from(await response.arrayBuffer()).toString() : '' }
}

describe('serveArtifactFile', () => {
  it('serves an image of the artifact, in a folder inside it too', async () => {
    expect(await get('shot.png')).toMatchObject({ status: 200, body: '0123456789' })
    expect((await get('shot.png')).headers.get('content-type')).toBe('image/png')
    expect((await get('shot.png')).headers.get('x-content-type-options')).toBe('nosniff')
    expect(await get('sub/frame.png')).toMatchObject({ status: 200, body: 'x' })
  })

  it('never leaves the folder: ../, its encodings, an encoded slash, a link out', async () => {
    // The URL parser folds ../ and %2e%2e before anything reads the path: what is left names another artifact, or none.
    expect((await get('../shot-2/x.png')).status).toBe(404)
    expect((await get('%2e%2e/%2e%2e/outside/secret.png')).status).toBe(400)
    // An encoded slash decodes inside one segment: refused by the containment check.
    expect((await get('%2F..%2F..%2F..%2F..%2F..%2F..%2Foutside%2Fsecret.png')).status).toBe(404)
    expect((await get('sub%2F..%2F..%2F..%2Fsecret.png')).status).toBe(404)
    expect((await get('link.png')).status).toBe(403)
    expect((await get('unknown.png')).status).toBe(404)
  })

  it('serves nothing from a folder outside .renshi, and never SVG or HTML', async () => {
    expect((await get('secret.png', {}, () => outside)).status).toBe(404)
    expect((await get('page.svg')).status).toBe(403)
    expect((await get('page.html')).status).toBe(403)
  })

  it('answers ranges, so a video seeks', async () => {
    const part = await get('shot.png', { range: 'bytes=2-4' })
    expect(part).toMatchObject({ status: 206, body: '234' })
    expect(part.headers.get('content-range')).toBe('bytes 2-4/10')
    expect(await get('shot.png', { range: 'bytes=-3' })).toMatchObject({ status: 206, body: '789' })
    expect(await get('shot.png', { range: 'bytes=7-' })).toMatchObject({ status: 206, body: '789' })
    expect((await get('shot.png', { range: 'bytes=10-' })).status).toBe(416)
    expect((await get('shot.png', { range: 'bytes=-0' })).status).toBe(416)
    expect(await get('shot.png', { range: 'bytes=a-b' })).toMatchObject({ status: 200, body: '0123456789' })
  })
})

describe('serveArtifactFile, media', () => {
  it.each([
    ['call.mp3', 'audio/mpeg'],
    ['call.m4a', 'audio/mp4'],
    ['call.wav', 'audio/wav'],
    ['CALL.OGG', 'audio/ogg'],
    ['run.webm', 'video/webm']
  ])('serves %s as %s, with ranges', async (file, type) => {
    writeFileSync(join(dir, file), '0123456789')
    const part = await get(file, { range: 'bytes=2-4' })
    expect(part).toMatchObject({ status: 206, body: '234' })
    expect(part.headers.get('content-type')).toBe(type)
  })

  it('serves names and folders that hold # or ?', async () => {
    const inside = join(root, 'C# app?', '.renshi', 'sessions', 's1', 'screenshots', 'shot-1')
    mkdirSync(inside, { recursive: true })
    writeFileSync(join(inside, 'a.png'), 'x')
    writeFileSync(join(dir, 'run #2.webm'), 'y')
    expect(await get('a.png', {}, () => inside)).toMatchObject({ status: 200, body: 'x' })
    expect(await get('run%20%232.webm')).toMatchObject({ status: 200, body: 'y' })
    writeFileSync(join(dir, 'shot #2.png'), 'z')
    expect(artifactImage({ dir: inside }, 'a.png')).toBe('data:image/png;base64,eA==')
    expect(artifactImage({ dir }, 'shot #2.png')).toBe('data:image/png;base64,eg==')
  })

  it('refuses a format the window cannot play', async () => {
    writeFileSync(join(dir, 'run.mov'), 'x')
    expect((await get('run.mov')).status).toBe(403)
  })
})

describe('serveSessionFile', () => {
  const cwd = () => join(root, 'copy')
  async function getProject(url: string, headers: Record<string, string> = {}) {
    const files = new SessionProjectFiles({
      sessionId: 's1',
      draft: () => false,
      attachables: { list: () => [], add: () => {}, changed: () => {}, attachedTo: () => [], folder: () => root },
      cwd,
      appRepository: () => undefined,
      agentWorking: () => false,
      data: { fileComments: [] },
      events: { fileChanged: () => {}, commentsChanged: () => {} },
      unsavedDir: join(root, 'unsaved'),
      edited: () => {},
      save: () => {}
    })
    const response = await serveSessionFile(new Request(url, { headers }), (sessionId, file) => {
      if (sessionId !== 's1') throw new Error('This session no longer exists.')
      return files.servedFile(file)
    })
    return { status: response.status, headers: response.headers, body: response.body ? Buffer.from(await response.arrayBuffer()).toString() : '' }
  }
  const status = async (path: string) => (await getProject(`renshi-artifact://project/s1/${path}`)).status

  it('serves pictures, videos and PDFs of the folder at the address the renderer builds, with ranges', async () => {
    mkdirSync(join(cwd(), 'docs', 'C# & co 100%'), { recursive: true })
    for (const [name, type] of [['shot #1?.png', 'image/png'], ['é.PDF', 'application/pdf'], ['run.webm', 'video/webm']]) {
      writeFileSync(join(cwd(), 'docs', 'C# & co 100%', name), '0123456789')
      const url = projectFileUrl('s1', `docs/C# & co 100%/${name}`, 'v1')
      const part = await getProject(url, { range: 'bytes=2-4' })
      expect(part).toMatchObject({ status: 206, body: '234' })
      expect(part.headers.get('content-type')).toBe(type)
      expect(part.headers.get('x-content-type-options')).toBe('nosniff')
    }
  })

  it('never serves SVG, HTML, text or a folder', async () => {
    for (const name of ['logo.svg', 'page.html', 'page.xhtml', 'notes.md', 'app.js', 'png']) {
      writeFileSync(join(cwd(), name), '<svg/>')
      expect(await status(name)).toBe(403)
    }
    mkdirSync(join(cwd(), 'folder.png'))
    expect(await status('folder.png')).toBe(404)
  })

  it('never leaves the folder, whatever the address, a link included; a link inside it is followed', async () => {
    expect(await status('%2F..%2F..%2Foutside%2Fsecret.png')).toBe(404)
    expect(await status('..%2Foutside%2Fsecret.png')).toBe(404)
    expect(await status(encodeURIComponent(join(outside, 'secret.png')))).toBe(404)
    symlinkSync(join(outside, 'secret.png'), join(cwd(), 'out.png'))
    symlinkSync(outside, join(cwd(), 'outdir'))
    expect(await status('out.png')).toBe(404)
    expect(await status('outdir/secret.png')).toBe(404)
    writeFileSync(join(cwd(), 'real.png'), 'x')
    writeFileSync(join(cwd(), 'page.html'), 'x')
    symlinkSync('real.png', join(cwd(), 'link.png'))
    symlinkSync('page.html', join(cwd(), 'page.png'))
    expect(await status('link.png')).toBe(200)
    // What a link names is what counts, not the link's own extension.
    expect(await status('page.png')).toBe(403)
  })

  it('refuses git\'s and Renshi\'s own files, an unknown session, a missing file, no file', async () => {
    mkdirSync(join(cwd(), '.git'))
    writeFileSync(join(cwd(), '.git', 'x.png'), 'x')
    expect(await status('.git/x.png')).toBe(404)
    expect(await status('.renshi/sessions/s1/screenshots/shot-1/shot.png')).toBe(404)
    expect(await status('gone.png')).toBe(404)
    expect(await status('')).toBe(400)
    expect((await getProject('renshi-artifact://project/s2/x.png')).status).toBe(404)
  })
})

describe('ensureFilesDir / attachableDir', () => {
  const session = () => join(root, 'project', '.renshi', 'sessions', 's2')

  it('makes the folder and has it and .renshi ignore themselves', () => {
    ensureFilesDir(session())
    expect(readFileSync(join(session(), '.gitignore'), 'utf8')).toBe('*\n')
    expect(readFileSync(join(root, 'project', '.renshi', '.gitignore'), 'utf8')).toBe('*\n')
  })

  it('leaves an unchanged .gitignore alone, and rewrites one that differs', () => {
    ensureFilesDir(session())
    const ignore = join(session(), '.gitignore')
    const outer = join(root, 'project', '.renshi', '.gitignore')
    const old = new Date('2020-01-01T00:00:00Z')
    utimesSync(ignore, old, old)
    writeFileSync(outer, 'node_modules\n')
    ensureFilesDir(session())
    expect(statSync(ignore).mtimeMs).toBe(old.getTime())
    expect(readFileSync(outer, 'utf8')).toBe('*\n')
  })

  it('makes one Attachable its own folder', () => {
    const made = attachableDir(session(), 'app-items', '15cb2719-aaaa', Date.parse('2026-12-11T14:05:48.123Z'))
    expect(made).toBe(join(session(), 'app-items', '2026-12-11T14-05-48-15cb2719'))
    expect(statSync(made).isDirectory()).toBe(true)
  })

  it('refuses a folder that is not a session files folder', () => {
    expect(() => ensureFilesDir(join(root, 'project'))).toThrow('Not a session files folder')
  })
})
