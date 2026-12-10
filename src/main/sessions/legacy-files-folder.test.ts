import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { FILES_FOLDER, LEGACY_FILES_FOLDER } from '../../shared/core/legacy-names'
import { filesFolderMover, moveFilesFolder, renameChatPaths, renameSessionPaths } from './legacy-files-folder'

const temp = () => mkdtempSync(join(tmpdir(), 'renshi-files-folder-'))

function write(path: string, text = 'x') {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
}

/** A working folder as an earlier version left it: an older session at the top, a newer one in sessions/<id>. */
function oldFolder() {
  const cwd = temp()
  const old = join(cwd, LEGACY_FILES_FOLDER)
  write(join(old, '.gitignore'), '*\n')
  write(join(old, 'captures', '2026-01-01-aaaa', 'shot.png'))
  write(join(old, 'sessions', 's2', '.gitignore'), '*\n')
  write(join(old, 'sessions', 's2', 'artifacts', 'plan.md'), '# Plan')
  return { cwd, old, current: join(cwd, FILES_FOLDER) }
}

describe('moveFilesFolder', () => {
  it('renames the folder, its .gitignore with it, and is a no-op after', () => {
    const { cwd, old, current } = oldFolder()
    expect(moveFilesFolder(cwd)).toEqual({ cwd, done: true, legacy: false })
    expect(existsSync(old)).toBe(false)
    expect(readFileSync(join(current, '.gitignore'), 'utf8')).toBe('*\n')
    expect(readFileSync(join(current, 'sessions', 's2', 'artifacts', 'plan.md'), 'utf8')).toBe('# Plan')
    expect(moveFilesFolder(cwd)).toEqual({ cwd, done: true, legacy: false })
  })

  it('is done at once in a folder that never had one', () => {
    const cwd = temp()
    expect(moveFilesFolder(cwd)).toEqual({ cwd, done: true, legacy: false })
    expect(existsSync(join(cwd, FILES_FOLDER))).toBe(false)
  })

  it('moves into a new folder that exists already what it does not have, and keeps the rest in the old one', () => {
    const { cwd, old, current } = oldFolder()
    write(join(current, '.gitignore'), '*\n')
    write(join(current, 'sessions', 's3', 'artifacts', 'new.md'), 'new')
    write(join(current, 'captures', '2026-01-01-aaaa', 'shot.png'), 'theirs')

    expect(moveFilesFolder(cwd)).toEqual({ cwd, done: false, legacy: false })
    expect(readFileSync(join(current, 'sessions', 's2', 'artifacts', 'plan.md'), 'utf8')).toBe('# Plan')
    expect(readFileSync(join(current, 'sessions', 's3', 'artifacts', 'new.md'), 'utf8')).toBe('new')
    expect(readFileSync(join(current, 'captures', '2026-01-01-aaaa', 'shot.png'), 'utf8')).toBe('theirs')
    // The clash stays where it was, still ignored by git.
    expect(readFileSync(join(old, 'captures', '2026-01-01-aaaa', 'shot.png'), 'utf8')).toBe('x')
    expect(readdirSync(old).sort()).toEqual(['.gitignore', 'captures'])
  })

  it('removes the old folder once a merge has emptied it', () => {
    const { cwd, old, current } = oldFolder()
    write(join(current, '.gitignore'), '*\n')
    write(join(current, 'sessions', 's3', 'notes.md'))
    expect(moveFilesFolder(cwd)).toEqual({ cwd, done: true, legacy: false })
    expect(existsSync(old)).toBe(false)
    expect(existsSync(join(current, 'captures', '2026-01-01-aaaa', 'shot.png'))).toBe(true)
  })

  it('leaves a linked folder alone, its sessions keeping it', () => {
    const cwd = temp()
    const elsewhere = temp()
    symlinkSync(elsewhere, join(cwd, LEGACY_FILES_FOLDER), 'junction')
    expect(moveFilesFolder(cwd)).toEqual({ cwd, done: false, legacy: true })
    expect(existsSync(join(cwd, FILES_FOLDER))).toBe(false)
  })

  it('leaves a folder holding files the user committed, its sessions keeping it', () => {
    const { cwd, old, current } = oldFolder()
    const tracked = vi.fn(() => true)
    expect(moveFilesFolder(cwd, undefined, tracked)).toEqual({ cwd, done: false, legacy: true })
    expect(tracked).toHaveBeenCalledWith(cwd)
    expect(existsSync(old)).toBe(true)
    expect(existsSync(current)).toBe(false)
  })

  it('logs a failed move and leaves the folder as it was', () => {
    const { cwd, old } = oldFolder()
    const log = vi.fn()
    // A file where the new folder would go: the merge cannot read it as a folder.
    write(join(cwd, FILES_FOLDER), 'not a folder')
    expect(moveFilesFolder(cwd, log)).toEqual({ cwd, done: false, legacy: false })
    expect(log).toHaveBeenCalled()
    expect(existsSync(join(old, 'sessions', 's2', 'artifacts', 'plan.md'))).toBe(true)
  })

  it('moves once per working folder however many sessions share it', () => {
    const { cwd } = oldFolder()
    const move = filesFolderMover({ move: true })
    expect(move(cwd)).toBe(move(cwd))
    expect(move(cwd).done).toBe(true)
  })

  it('moves nothing on a data folder given with --user-data-dir, its sessions keeping the old folder', () => {
    const { cwd, old, current } = oldFolder()
    expect(filesFolderMover({ move: false })(cwd)).toEqual({ cwd, done: false, legacy: true })
    expect(existsSync(old)).toBe(true)
    expect(existsSync(current)).toBe(false)
  })

  it('tries a working folder missing at launch again when it is asked for later, and moves it then', () => {
    const { cwd, old, current } = oldFolder()
    const later = `${cwd}-mounted-later`
    const move = filesFolderMover({ move: true })
    // Missing: nothing is decided, saved paths are left as they are.
    expect(move(later)).toEqual({ cwd: later, done: false, legacy: false })
    renameSync(cwd, later)
    expect(move(later)).toEqual({ cwd: later, done: true, legacy: false })
    expect(existsSync(join(later, FILES_FOLDER, 'sessions', 's2', 'artifacts', 'plan.md'))).toBe(true)
    expect(existsSync(old) || existsSync(current)).toBe(false)
  })
})

describe('saved paths', () => {
  const sessionFile = (cwd: string, folder: string) => ({
    version: 2,
    meta: { id: 's2', cwd, project: cwd, files: 'session' },
    findings: [],
    artifacts: [
      { kind: 'capture', id: 'c1', dir: join(cwd, folder, 'captures', '2026-01-01-aaaa') },
      { kind: 'artifact-ref', id: 'r1', dir: join(cwd, folder, 'sessions', 's2', 'refs', 'r1'), path: join(cwd, folder, 'sessions', 's2', 'artifacts', 'plan.md') },
      { kind: 'test-batch', id: 'b1', dir: join(cwd, folder, 'sessions', 's2', 'tests', 'b1'), cases: [{ batch: { dir: join(cwd, folder, 'sessions', 's2', 'tests', 'b1') } }] },
      // Not under the files folder: a name that only starts the same, an upload kept elsewhere.
      { kind: 'upload', id: 'u1', dir: join(cwd, `${folder}-other`, 'u1'), paths: [join(cwd, 'README.md')] }
    ]
  })

  it('reads every path under the old folder with the new name once it is gone, in place, and only once', () => {
    const { cwd } = oldFolder()
    const state = moveFilesFolder(cwd)
    const file = sessionFile(cwd, LEGACY_FILES_FOLDER)
    expect(renameSessionPaths(file, state)).toBe(5)
    const renamed = sessionFile(cwd, FILES_FOLDER)
    expect(file).toEqual({ ...renamed, artifacts: [...renamed.artifacts.slice(0, 3), sessionFile(cwd, LEGACY_FILES_FOLDER).artifacts[3]] })
    expect(renameSessionPaths(file, state)).toBe(0)
  })

  it('keeps the old name where a merge left the file in the old folder', () => {
    const { cwd, current } = oldFolder()
    write(join(current, 'captures', '2026-01-01-aaaa', 'shot.png'), 'theirs')
    const state = moveFilesFolder(cwd)
    const file = sessionFile(cwd, LEGACY_FILES_FOLDER)
    renameSessionPaths(file, state)
    expect(file.artifacts[0]!.dir).toBe(join(cwd, LEGACY_FILES_FOLDER, 'captures', '2026-01-01-aaaa'))
    expect(file.artifacts[1]!.path).toBe(join(cwd, FILES_FOLDER, 'sessions', 's2', 'artifacts', 'plan.md'))
  })

  it('changes nothing while the move has not happened', () => {
    const { cwd } = oldFolder()
    const file = sessionFile(cwd, LEGACY_FILES_FOLDER)
    expect(renameSessionPaths(file, { cwd, done: false, legacy: true })).toBe(0)
    expect(file).toEqual(sessionFile(cwd, LEGACY_FILES_FOLDER))
  })

  it('renames what a chat’s messages carried and leaves the rest of the transcript as it happened', () => {
    const { cwd } = oldFolder()
    const state = moveFilesFolder(cwd)
    const shot = (folder: string) => join(cwd, folder, 'captures', '2026-01-01-aaaa')
    const chat = {
      items: [
        { kind: 'user', text: 'Look', artifacts: [{ kind: 'capture', id: 'c1', dir: shot(LEGACY_FILES_FOLDER) }] },
        { kind: 'tool', input: { file_path: join(shot(LEGACY_FILES_FOLDER), 'shot.png') }, output: shot(LEGACY_FILES_FOLDER) }
      ]
    }
    expect(renameChatPaths(chat, state)).toBe(1)
    expect(chat.items[0]!.artifacts![0]!.dir).toBe(shot(FILES_FOLDER))
    expect(chat.items[1]!.input!.file_path).toBe(join(shot(LEGACY_FILES_FOLDER), 'shot.png'))
  })
})
