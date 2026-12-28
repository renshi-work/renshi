import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { attachableImages, attachableMainFile, attachablePrompt, MAIN_KINDS } from '.'
import { FIXTURE_KINDS, FIXTURES } from '../../shared/attachables/test-fixtures'
import { SHARED_KINDS, type Attachable } from '../../shared/attachables'

/** The snapshots were taken from the per-kind switches this registry replaced (artifacts.ts `artifactSection`, `artifactMainFile`). */
const each = <T>(f: (a: Attachable) => T) => Object.fromEntries(FIXTURES.map((a) => [a.id, f(a)]))

describe('main Attachable kinds', () => {
  it('has an entry for every kind, and the fixtures cover them all', () => {
    expect(Object.keys(MAIN_KINDS).sort()).toEqual(Object.keys(SHARED_KINDS).sort())
    expect([...FIXTURE_KINDS].sort()).toEqual(Object.keys(MAIN_KINDS).sort())
  })
  it('keeps each kind in its own folder', () => {
    expect(Object.fromEntries(Object.entries(MAIN_KINDS).map(([kind, k]) => [kind, k.folder]))).toEqual({
      recording: 'recordings',
      annotation: 'annotations',
      screenshot: 'screenshots',
      clip: 'clips',
      'test-batch': 'test-batches',
      'test-cases': 'test-cases',
      download: 'downloads',
      'artifact-ref': 'artifact-refs',
      upload: 'uploads',
      'upload-ref': 'upload-refs',
      'file-ref': 'file-refs',
      'plugin-ref': 'plugin-refs',
      'app-item': 'app-items',
      quote: 'quotes'
    })
  })
  it('prompt sections', () => expect(each((a) => attachablePrompt(a, undefined, 'Attachment 2'))).toMatchSnapshot())
  it('prompt sections, images as paths only', () => expect(each((a) => attachablePrompt(a, undefined, undefined, false))).toMatchSnapshot())
  it('prompt sections without the artifact tools', () => expect(each((a) => attachablePrompt(a, false))).toMatchSnapshot())
  it('main files', () => expect(each(attachableMainFile)).toMatchSnapshot())
  it('sends uploaded pictures and element comments’ screenshots as images, once they are on disk', () => {
    const images = (a: Attachable) => MAIN_KINDS[a.kind].images?.(a as never) ?? []
    expect(each(images)).toMatchObject({ up: ['/nowhere/uploads/up/photo.png'], note: ['/nowhere/annotations/note/screenshot.jpg'], shot: [], 'up-text': [], dl: [] })
    expect(FIXTURES.flatMap(attachableImages)).toEqual([])
  })
  it('selects the file itself in the file manager once it is on disk', () => {
    const root = mkdtempSync(join(tmpdir(), 'renshi-kinds-'))
    try {
      const at = (a: Attachable) => ({ ...a, dir: join(root, a.id), ...('path' in a && a.kind === 'upload' ? { path: join(root, a.id, a.file ?? '') } : {}) }) as Attachable
      const files: Record<string, string> = { rec: 'recording.mp4', note: 'screenshot.jpg', shot: 'screenshot-a.png', dl: 'invoice.png', up: 'photo.png' }
      for (const [id, file] of Object.entries(files)) {
        mkdirSync(join(root, id), { recursive: true })
        writeFileSync(join(root, id, file), '')
      }
      const found = FIXTURES.filter((a) => a.id in files).map(at)
      expect(Object.fromEntries(found.map((a) => [a.id, attachableMainFile(a)]))).toEqual(
        Object.fromEntries(Object.entries(files).map(([id, file]) => [id, join(root, id, file)]))
      )
      expect(found.flatMap(attachableImages)).toEqual([join(root, 'note', 'screenshot.jpg'), join(root, 'up', 'photo.png')])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
