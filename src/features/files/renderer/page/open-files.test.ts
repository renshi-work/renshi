import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACKUP_DELAY, createOpenFiles, isEditable, mergedText, SAVE_DELAY, type DiskFile, type FilesAdapter, type OpenFiles, type WriteResult } from './open-files'

const BASE = 'one\ntwo\nthree\nfour\nfive\n'

/** A disk in memory: versions count up, every write is checked, and what saves cost is told. */
function disk(saving: FilesAdapter['saving']) {
  const there = new Map<string, DiskFile>()
  let versions = 0
  const put = (id: string, text: string): string => {
    const version = `v${++versions}`
    there.set(id, { kind: 'text', text, version, size: text.length })
    return version
  }
  const now = (id: string): DiskFile => there.get(id) ?? { kind: 'missing' }
  const adapter = {
    saving,
    read: vi.fn(async (id: string) => now(id)),
    write: vi.fn(async (id: string, text: string, base: string | null): Promise<WriteResult> => {
      const file = now(id)
      if ((file.kind === 'missing' ? null : file.version) !== base) return { ok: false, disk: file }
      return { ok: true, version: put(id, text) }
    }),
    keepCopy: vi.fn(async (_id: string, _text: string) => {})
  } satisfies FilesAdapter
  const textOf = (id: string) => {
    const file = now(id)
    return file.kind === 'text' ? file.text : null
  }
  return { put, adapter, textOf, there }
}

const settled = () => vi.advanceTimersByTimeAsync(0)

describe('open files', () => {
  let files: OpenFiles
  let on: ReturnType<typeof disk>
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  async function opened(saving: FilesAdapter['saving'], id = 'a.ts') {
    on = disk(saving)
    const version = on.put(id, BASE)
    files = createOpenFiles(on.adapter)
    const leave = files.open(id)
    await settled()
    return { version, leave, file: () => files.get(id)! }
  }

  describe('renamed on disk', () => {
    it('keeps the unsaved text and its revision under the new id, and saves it there', async () => {
      const { leave } = await opened('auto', 'f/a.md')
      files.edit('f/a.md', 'mine\n')
      const { revision } = files.get('f/a.md')!
      // The disk renamed first, as main does.
      on.there.set('f/b.md', on.there.get('f/a.md')!)
      on.there.delete('f/a.md')
      expect(files.rename('f/a.md', 'f/b.md')).toBe(true)
      expect(files.get('f/a.md')).toBeUndefined()
      expect(files.get('f/b.md')).toMatchObject({ id: 'f/b.md', text: 'mine\n', dirty: true, revision })
      // The page of the old id goes, the new one comes.
      leave()
      files.open('f/b.md')
      await vi.advanceTimersByTimeAsync(SAVE_DELAY)
      expect(on.textOf('f/b.md')).toBe('mine\n')
      expect(on.textOf('f/a.md')).toBeNull()
    })

    it('moves every file under a folder', async () => {
      on = disk('auto')
      on.put('f/d/x.md', BASE)
      on.put('f/d/e/y.md', BASE)
      on.put('f/dz.md', BASE)
      files = createOpenFiles(on.adapter)
      for (const id of ['f/d/x.md', 'f/d/e/y.md', 'f/dz.md']) files.open(id)
      await settled()
      expect(files.renamePrefix('f/d', 'f/n')).toBe(true)
      expect([...files.store.get().keys()].sort()).toEqual(['f/dz.md', 'f/n/e/y.md', 'f/n/x.md'])
    })

    it('refuses a new id that is open already, changing nothing', async () => {
      await opened('auto', 'a.md')
      on.put('b.md', BASE)
      files.open('b.md')
      await settled()
      expect(files.rename('a.md', 'b.md')).toBe(false)
      expect([...files.store.get().keys()].sort()).toEqual(['a.md', 'b.md'])
    })
  })

  describe('saved by hand', () => {
    it('is saved once a file found read-only while it had edits can be written again', async () => {
      const { file } = await opened('manual')
      files.edit('a.ts', 'mine\n')
      on.there.set('a.ts', { ...(file().disk as DiskFile & { kind: 'text' }), readOnly: 'permission' })
      on.adapter.write.mockRejectedValueOnce(new Error('read-only'))
      files.open('a.ts')
      await settled()
      expect(await files.save('a.ts')).toBe(false)
      expect(file()).toMatchObject({ dirty: true, text: 'mine\n', error: { doing: 'save' }, disk: { readOnly: 'permission' } })
      expect(await files.save('a.ts')).toBe(true)
      expect(on.textOf('a.ts')).toBe('mine\n')
      expect(isEditable(file(), 'manual')).toBe(true)
    })

    it('is unsaved until it is saved, or until the edit is undone', async () => {
      const { file } = await opened('manual')
      expect(file()).toMatchObject({ text: BASE, dirty: false, revision: 1 })
      files.edit('a.ts', BASE + 'six\n')
      expect(file().dirty).toBe(true)
      files.edit('a.ts', BASE)
      expect(file().dirty).toBe(false)
      files.edit('a.ts', BASE + 'six\n')
      await vi.advanceTimersByTimeAsync(60_000)
      expect(on.textOf('a.ts')).toBe(BASE)
      expect(await files.save('a.ts')).toBe(true)
      expect(on.textOf('a.ts')).toBe(BASE + 'six\n')
      expect(file()).toMatchObject({ dirty: false, savedAt: expect.any(Number), revision: 1 })
    })

    it('keeps the edits of a file when another one is opened, and lets go of a file without any', async () => {
      const { leave } = await opened('manual')
      on.put('b.ts', 'b\n')
      files.edit('a.ts', 'mine\n')
      leave()
      const leaveB = files.open('b.ts')
      await settled()
      leaveB()
      await settled()
      expect([...files.store.get().keys()]).toEqual(['a.ts'])
      files.open('a.ts')
      await settled()
      expect(files.get('a.ts')).toMatchObject({ text: 'mine\n', dirty: true })
      expect(files.unsaved()).toEqual(['a.ts'])
    })

    it('writes a document out once typing pauses, before a save and as its page goes', async () => {
      const { file, leave } = await opened('manual')
      const text = vi.fn(() => BASE)
      files.edit('a.ts', text)
      expect(file().dirty).toBe(true)
      expect(text).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(400)
      expect(file().dirty).toBe(false)
      files.edit('a.ts', () => 'saved\n')
      await files.save('a.ts')
      expect(on.textOf('a.ts')).toBe('saved\n')
      files.edit('a.ts', () => 'left\n')
      leave()
      expect(file()).toMatchObject({ text: 'left\n', dirty: true })
    })

    it('what is typed while a save is under way is still unsaved after it, and saves next', async () => {
      const { file } = await opened('manual')
      files.edit('a.ts', 'first\n')
      const save = files.save('a.ts')
      await Promise.resolve()
      files.edit('a.ts', 'first, second\n')
      expect(await save).toBe(false)
      expect(file()).toMatchObject({ text: 'first, second\n', dirty: true, theirs: null })
      expect(await files.save('a.ts')).toBe(true)
      expect(on.textOf('a.ts')).toBe('first, second\n')
    })
  })

  describe('written by someone else', () => {
    it('is read again when nothing was typed', async () => {
      const { file } = await opened('manual')
      const version = on.put('a.ts', 'theirs\n')
      files.changed('a.ts', { by: 'agent', version })
      await settled()
      expect(file()).toMatchObject({ text: 'theirs\n', dirty: false, theirs: null, revision: 2 })
    })

    it('asks when there are unsaved edits, once the writing ends; nothing on either side is lost', async () => {
      const { file } = await opened('manual')
      files.edit('a.ts', BASE.replace('one', 'ONE'))
      files.changed('a.ts', { by: 'agent', version: on.put('a.ts', 'half'), writing: true })
      await settled()
      expect(file()).toMatchObject({ writing: true, theirs: null, dirty: true })
      expect(isEditable(file(), 'manual')).toBe(false)
      const version = on.put('a.ts', BASE.replace('four', 'FOUR'))
      files.changed('a.ts', { by: 'agent', version, writing: false })
      await settled()
      expect(file()).toMatchObject({ writing: false, text: BASE.replace('one', 'ONE'), theirs: { by: 'agent', disk: { version } } })
      expect(mergedText(file())).toBe('ONE\ntwo\nthree\nFOUR\nfive\n')
      // A save does not go through while the choice is open.
      expect(await files.save('a.ts')).toBe(false)
      expect(on.adapter.write).not.toHaveBeenCalled()
    })

    const conflict = async (mine: string, theirs: string) => {
      const at = await opened('manual')
      files.edit('a.ts', mine)
      files.changed('a.ts', { by: 'agent', version: on.put('a.ts', theirs) })
      await settled()
      return at
    }

    it('Keep both: their text with the edits, unsaved, over their version', async () => {
      const { file } = await conflict(BASE.replace('one', 'ONE'), BASE.replace('five', 'FIVE'))
      files.keepBoth('a.ts')
      expect(file()).toMatchObject({ text: 'ONE\ntwo\nthree\nfour\nFIVE\n', dirty: true, theirs: null, revision: 2 })
      expect(await files.save('a.ts')).toBe(true)
      expect(on.textOf('a.ts')).toBe('ONE\ntwo\nthree\nfour\nFIVE\n')
    })

    it('has no Keep both for the same lines: Keep mine replaces theirs at the next save, Use theirs drops the edits', async () => {
      const { file } = await conflict('MINE\n', 'THEIRS\n')
      expect(mergedText(file())).toBeNull()
      files.keepBoth('a.ts')
      expect(file().theirs).not.toBeNull()
      files.keepMine('a.ts')
      expect(file()).toMatchObject({ text: 'MINE\n', dirty: true, theirs: null, revision: 1 })
      expect(on.textOf('a.ts')).toBe('THEIRS\n')
      expect(await files.save('a.ts')).toBe(true)
      expect(on.textOf('a.ts')).toBe('MINE\n')

      const again = await conflict('MINE\n', 'THEIRS\n')
      files.useTheirs('a.ts')
      expect(again.file()).toMatchObject({ text: 'THEIRS\n', dirty: false, theirs: null })
    })

    it('finds out at the save when nobody told', async () => {
      const { file } = await opened('manual')
      files.edit('a.ts', 'mine\n')
      on.put('a.ts', 'theirs\n')
      expect(await files.save('a.ts')).toBe(false)
      expect(on.textOf('a.ts')).toBe('theirs\n')
      expect(file()).toMatchObject({ text: 'mine\n', theirs: { by: 'other' } })
      // Then told who it was.
      files.changed('a.ts', { by: 'agent', version: file().theirs!.disk.version })
      expect(file().theirs!.by).toBe('agent')
    })

    it('is no conflict when both made the same text, or when the text came back', async () => {
      const { file } = await conflict('same\n', 'same\n')
      expect(file()).toMatchObject({ dirty: false, theirs: null })
      const back = await conflict('mine\n', BASE)
      expect(back.file()).toMatchObject({ text: 'mine\n', dirty: true, theirs: null })
      expect(await files.save('a.ts')).toBe(true)
    })

    it('keeps the text of what was typed between a read and its answer', async () => {
      const { file } = await opened('manual')
      let answer!: (file: DiskFile) => void
      on.adapter.read.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
      files.changed('a.ts', { by: 'agent', version: 'v9' })
      await settled()
      files.edit('a.ts', 'typed\n')
      answer({ kind: 'text', text: 'theirs\n', version: 'v9', size: 7 })
      await settled()
      expect(file()).toMatchObject({ text: 'typed\n', dirty: true, theirs: { disk: { version: 'v9' } } })
    })

    it('a deleted file keeps its text and can be saved again', async () => {
      const { file } = await opened('manual')
      on.there.delete('a.ts')
      files.changed('a.ts', { by: 'other', version: null })
      await settled()
      expect(file()).toMatchObject({ deleted: true, text: BASE, dirty: false })
      files.edit('a.ts', 'mine\n')
      expect(await files.save('a.ts')).toBe(false)
      expect(on.textOf('a.ts')).toBeNull()
      expect(await files.saveAgain('a.ts')).toBe(true)
      expect(on.textOf('a.ts')).toBe('mine\n')
      expect(file()).toMatchObject({ deleted: false, dirty: false })
    })
  })

  describe('a window that goes without asking', () => {
    /** A disk that also keeps the copies. */
    function backedDisk() {
      on = disk('manual')
      const copies = new Map<string, { text: string; base: { text: string; version: string } }>()
      const adapter = {
        ...on.adapter,
        backUp: vi.fn(async (id: string, edits: { text: string; base: { text: string; version: string } } | null) => void (edits ? copies.set(id, edits) : copies.delete(id))),
        backedUp: async () => [...copies].map(([id, edits]) => ({ id, ...edits }))
      } satisfies FilesAdapter
      return { adapter, copies }
    }

    it('finds the edits again, at most a second of them lost, and saves them', async () => {
      const { adapter, copies } = backedDisk()
      on.put('a.ts', BASE)
      files = createOpenFiles(adapter)
      files.open('a.ts')
      await settled()
      files.edit('a.ts', 'one')
      await vi.advanceTimersByTimeAsync(BACKUP_DELAY / 2)
      files.edit('a.ts', () => 'one two')
      await vi.advanceTimersByTimeAsync(BACKUP_DELAY / 2)
      expect(copies.get('a.ts')).toEqual({ text: 'one two', base: { text: BASE, version: 'v1' } })
      expect(adapter.backUp).toHaveBeenCalledTimes(1)
      // Crashed.
      files = createOpenFiles(adapter)
      expect(await files.restored).toEqual(['a.ts'])
      await settled()
      expect(files.get('a.ts')).toMatchObject({ text: 'one two', dirty: true, theirs: null })
      expect(files.unsaved()).toEqual(['a.ts'])
      expect(await files.save('a.ts')).toBe(true)
      expect(on.textOf('a.ts')).toBe('one two')
      expect(copies.size).toBe(0)
    })

    it('keeps the last edits as it reloads, and asks when the file changed meanwhile', async () => {
      const { adapter, copies } = backedDisk()
      on.put('a.ts', BASE)
      files = createOpenFiles(adapter)
      files.open('a.ts')
      await settled()
      files.edit('a.ts', () => BASE.replace('one', 'ONE'))
      files.leaving()
      expect(copies.get('a.ts')?.text).toBe(BASE.replace('one', 'ONE'))
      on.put('a.ts', BASE.replace('five', 'FIVE'))
      files = createOpenFiles(adapter)
      // The page opens before the copies are back: they come first all the same.
      files.open('a.ts')
      await settled()
      expect(files.get('a.ts')).toMatchObject({ text: BASE.replace('one', 'ONE'), dirty: true })
      expect(mergedText(files.get('a.ts')!)).toBe(BASE.replace('one', 'ONE').replace('five', 'FIVE'))
    })

    it('has no copy left once the edits are undone, dropped, or the same as on disk', async () => {
      const { adapter, copies } = backedDisk()
      on.put('a.ts', BASE)
      files = createOpenFiles(adapter)
      files.open('a.ts')
      await settled()
      for (const end of [() => files.edit('a.ts', BASE), () => files.discard(['a.ts'])]) {
        files.edit('a.ts', 'x')
        await vi.advanceTimersByTimeAsync(BACKUP_DELAY)
        expect(copies.size).toBe(1)
        end()
        await settled()
        expect(copies.size).toBe(0)
      }
      files.edit('a.ts', 'same')
      await vi.advanceTimersByTimeAsync(BACKUP_DELAY)
      on.put('a.ts', 'same')
      files = createOpenFiles(adapter)
      await files.restored
      await settled()
      expect([copies.size, files.store.get().size]).toEqual([0, 0])
    })

    it('backs up what cannot be saved in time: a save or a read under way, or saves that fail', async () => {
      const { file } = await opened('auto')
      const backUp = vi.fn(async () => {})
      Object.assign(on.adapter, { backUp })
      for (const under of ['a save', 'a read', 'a failed save']) {
        const before = `one, under ${under}`
        if (under === 'a read') {
          on.adapter.read.mockReturnValueOnce(new Promise(() => {}))
          files.changed('a.ts', { by: 'other' })
          await settled()
        }
        files.edit('a.ts', before)
        if (under === 'a save') {
          on.adapter.write.mockReturnValueOnce(new Promise(() => {}))
          void files.save('a.ts')
        } else if (under === 'a failed save') {
          on.adapter.write.mockRejectedValueOnce(new Error('full'))
          await files.save('a.ts')
        }
        await settled()
        files.edit('a.ts', `${before}, two`)
        // After a failed save it is tried again, with nobody left to hear the answer.
        if (under === 'a failed save') on.adapter.write.mockReturnValueOnce(new Promise(() => {}))
        files.leaving()
        await settled()
        if (under !== 'a failed save') expect(on.adapter.keepCopy, under).toHaveBeenCalledWith('a.ts', `${before}, two`)
        expect(backUp, under).toHaveBeenLastCalledWith('a.ts', expect.objectContaining({ text: `${before}, two` }))
        expect(file().text).toBe(`${before}, two`)
        // The next window.
        files.close()
        files = createOpenFiles(on.adapter)
        files.open('a.ts')
        await settled()
      }
    })

    it('brings back where a link leads, before anything is saved through it', async () => {
      const { adapter } = backedDisk()
      const version = on.put('a.ts', BASE)
      files = createOpenFiles(adapter)
      files.open('a.ts')
      await settled()
      files.edit('a.ts', 'mine')
      files.leaving()
      on.there.set('a.ts', { kind: 'text', text: BASE, version, size: 1, linkedTo: '/home/rc' })
      files = createOpenFiles(adapter)
      expect(await files.restored).toEqual(['a.ts'])
      expect(files.get('a.ts')).toMatchObject({ text: 'mine', dirty: true, disk: { linkedTo: '/home/rc' } })
    })

    it('saves what came back by itself where files do, and says what still waits', async () => {
      on = disk('auto')
      const version = on.put('a.ts', BASE)
      on.put('b.ts', 'theirs')
      const copies = [{ id: 'a.ts', text: 'mine a', base: { text: BASE, version } }, { id: 'b.ts', text: 'mine b', base: { text: BASE, version: 'v0' } }]
      files = createOpenFiles({ ...on.adapter, backedUp: async () => copies })
      expect(await files.restored).toEqual(['b.ts'])
      expect(on.textOf('a.ts')).toBe('mine a')
      expect(files.get('b.ts')).toMatchObject({ text: 'mine b', theirs: { disk: { text: 'theirs' } } })
    })

    it('saves what saves by itself, and keeps a copy of what waits for a choice', async () => {
      await opened('auto')
      files.edit('a.ts', 'mine')
      files.leaving()
      await settled()
      expect(on.textOf('a.ts')).toBe('mine')
      files.edit('a.ts', 'mine, more')
      on.put('a.ts', 'theirs')
      await files.save('a.ts')
      files.edit('a.ts', 'mine, more still')
      files.leaving()
      expect(on.adapter.keepCopy).toHaveBeenCalledWith('a.ts', 'mine, more still')
    })
  })

  it('says why a save failed, keeps the text, and saves at the next try', async () => {
    const { file } = await opened('manual')
    files.edit('a.ts', 'mine\n')
    on.adapter.write.mockRejectedValueOnce(new Error('This file is read-only on disk.'))
    expect(await files.save('a.ts')).toBe(false)
    expect(file()).toMatchObject({ dirty: true, saving: false, text: 'mine\n', error: { doing: 'save', message: 'This file is read-only on disk.' } })
    expect(await files.save('a.ts')).toBe(true)
    expect(file()).toMatchObject({ dirty: false, error: null })
  })

  it('“Don’t save” holds for a save that is still under way: nothing typed before it comes back as unsaved', async () => {
    const { file } = await opened('manual')
    for (const typedOn of [false, true]) {
      const base = on.textOf('a.ts')!
      let end!: () => void
      const write = on.adapter.write.getMockImplementation()!
      on.adapter.write.mockImplementationOnce((id, text, version) => new Promise<void>((done) => (end = done)).then(() => write(id, text, version)))
      files.edit('a.ts', `dropped ${typedOn}`)
      void files.saveAll()
      await settled()
      files.discard()
      expect(file()).toMatchObject({ text: base, dirty: false })
      if (typedOn) files.edit('a.ts', 'typed since')
      end()
      await settled()
      expect(file()).toMatchObject(typedOn ? { text: 'typed since', dirty: true } : { text: 'dropped false', dirty: false })
    }
    expect(await files.save('a.ts')).toBe(true)
    expect(on.textOf('a.ts')).toBe('typed since')
  })

  it('goes on saying why a deleted file could not be written again when it hears of the deletion twice', async () => {
    const { file } = await opened('manual')
    files.edit('a.ts', 'mine')
    on.there.delete('a.ts')
    files.changed('a.ts', { by: 'other', version: null })
    await settled()
    on.adapter.write.mockRejectedValueOnce(new Error('This file is now a link.'))
    expect(await files.saveAgain('a.ts')).toBe(false)
    files.changed('a.ts', { by: 'other', version: null })
    await settled()
    expect(file()).toMatchObject({ deleted: true, dirty: true, error: { message: 'This file is now a link.' } })
    expect(await files.saveAgain('a.ts')).toBe(true)
  })

  it('never saves what is read-only, or not text', async () => {
    const { file } = await opened('manual')
    on.there.set('a.ts', { kind: 'text', text: 'caf�', version: 'v5', size: 4, readOnly: 'encoding' })
    files.changed('a.ts', { by: 'other', version: 'v5' })
    await settled()
    expect(isEditable(file(), 'manual')).toBe(false)
    files.edit('a.ts', 'x')
    expect(await files.save('a.ts')).toBe(false)
    expect(on.adapter.write).not.toHaveBeenCalled()
  })

  it('closing: saves them all, or drops them all; a file in conflict keeps the answer at no', async () => {
    const { file } = await opened('manual')
    on.put('b.ts', 'b\n')
    files.open('b.ts')
    await settled()
    files.edit('a.ts', 'mine a\n')
    files.edit('b.ts', 'mine b\n')
    on.put('b.ts', 'theirs b\n')
    expect(files.unsaved()).toEqual(['a.ts', 'b.ts'])
    expect(await files.saveAll()).toBe(false)
    expect([on.textOf('a.ts'), on.textOf('b.ts')]).toEqual(['mine a\n', 'theirs b\n'])
    expect(files.unsaved()).toEqual(['b.ts'])
    files.discard()
    expect(files.unsaved()).toEqual([])
    expect(files.get('b.ts')).toMatchObject({ text: 'theirs b\n', theirs: null })
    expect(file().text).toBe('mine a\n')
  })

  describe('saved by itself', () => {
    it('saves a moment after the last edit, and at once when the page goes', async () => {
      const { leave } = await opened('auto')
      files.edit('a.ts', () => 'one')
      await vi.advanceTimersByTimeAsync(SAVE_DELAY - 1)
      files.edit('a.ts', () => 'one two')
      await vi.advanceTimersByTimeAsync(SAVE_DELAY - 1)
      expect(on.adapter.write).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(on.textOf('a.ts')).toBe('one two')
      files.edit('a.ts', () => 'one two three')
      leave()
      await settled()
      expect(on.textOf('a.ts')).toBe('one two three')
      expect(files.store.get().size).toBe(0)
    })

    it('tries to save what was typed as the agent writes, so that a copy is kept, then asks', async () => {
      const { file } = await opened('auto')
      files.edit('a.ts', () => 'mine\n')
      on.put('a.ts', 'theirs\n')
      files.changed('a.ts', { by: 'agent', writing: true })
      await settled()
      expect(on.adapter.write).toHaveBeenCalledWith('a.ts', 'mine\n', expect.any(String))
      expect(on.textOf('a.ts')).toBe('theirs\n')
      on.put('a.ts', 'theirs, more\n')
      files.changed('a.ts', { by: 'agent', writing: false })
      await settled()
      expect(file()).toMatchObject({ text: 'mine\n', theirs: { by: 'agent', disk: { text: 'theirs, more\n' } } })
      // Edits go on being held, not saved, until the user chooses; then they save by themselves.
      files.edit('a.ts', () => 'mine, more\n')
      await vi.advanceTimersByTimeAsync(SAVE_DELAY)
      expect(on.textOf('a.ts')).toBe('theirs, more\n')
      files.keepMine('a.ts')
      await settled()
      expect(on.textOf('a.ts')).toBe('mine, more\n')
    })

    it('keeps what was typed during a conflict when a version takes its place, and says when it could not', async () => {
      await opened('auto')
      files.edit('a.ts', 'mine')
      on.put('a.ts', 'theirs')
      await files.save('a.ts')
      files.edit('a.ts', 'mine, a paragraph more')
      expect(await files.save('a.ts')).toBe(false)
      on.adapter.keepCopy.mockRejectedValueOnce(new Error('full'))
      expect(await files.keep('a.ts')).toBe(false)
      expect(await files.keep('a.ts')).toBe(true)
      files.show('a.ts', { kind: 'text', text: 'old', version: 'v9', size: 3 })
      expect(files.get('a.ts')).toMatchObject({ text: 'old', dirty: false, theirs: null })
      expect(on.adapter.keepCopy).toHaveBeenLastCalledWith('a.ts', 'mine, a paragraph more')
      // Without asking first, it is still kept.
      files.edit('a.ts', 'typed in the old one')
      files.show('a.ts', { kind: 'text', text: 'older', version: 'v10', size: 3 })
      expect(on.adapter.keepCopy).toHaveBeenLastCalledWith('a.ts', 'typed in the old one')
    })

    it('saves the edits that waited once the agent puts its text back', async () => {
      const { version } = await opened('auto')
      files.edit('a.ts', 'mine')
      on.put('a.ts', 'theirs')
      await files.save('a.ts')
      on.there.set('a.ts', { kind: 'text', text: BASE, version, size: 1 })
      files.changed('a.ts', { by: 'agent', version })
      await vi.advanceTimersByTimeAsync(SAVE_DELAY)
      expect(on.textOf('a.ts')).toBe('mine')
    })

    it('says which files are neither saved nor kept when the window goes', async () => {
      await opened('auto')
      on.put('b.ts', BASE)
      files.open('b.ts')
      await settled()
      for (const id of ['a.ts', 'b.ts']) files.edit(id, `mine ${id}`)
      on.adapter.write.mockRejectedValue(new Error('full'))
      on.adapter.keepCopy.mockImplementation(async (id) => {
        if (id === 'b.ts') throw new Error('full')
      })
      expect(await files.saveByItself()).toEqual(['b.ts'])
    })

    it('keeps a copy of the edits the user drops', async () => {
      await opened('auto')
      files.edit('a.ts', 'mine\n')
      files.changed('a.ts', { by: 'agent', version: on.put('a.ts', 'theirs\n') })
      await settled()
      files.useTheirs('a.ts')
      expect(on.adapter.keepCopy).toHaveBeenCalledWith('a.ts', 'mine\n')
    })

    it('keeps a conflict when its page goes, and shows it again', async () => {
      const { leave } = await opened('auto')
      files.edit('a.ts', 'mine\n')
      on.put('a.ts', 'theirs\n')
      leave()
      await settled()
      files.open('a.ts')
      await settled()
      expect(files.get('a.ts')).toMatchObject({ text: 'mine\n', dirty: true, theirs: { disk: { text: 'theirs\n' } } })
    })

    it('loses nothing over a long run of edits, agent writes and choices', async () => {
      let seed = 11
      const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
      const { file } = await opened('auto')
      const typed: string[] = []
      for (let i = 0; i < 400; i++) {
        const step = random(5)
        if (step < 3) {
          typed.push(`t${i}`)
          files.edit('a.ts', file().text + `t${i}\n`)
        } else if (step === 3) files.changed('a.ts', { by: 'agent', version: on.put('a.ts', `a${i}\n` + (on.textOf('a.ts') ?? '')), writing: random(2) === 0 })
        else await vi.advanceTimersByTimeAsync(random(900))
        if (file().theirs) {
          if (mergedText(file()) === null) files.keepMine('a.ts')
          else files.keepBoth('a.ts')
        }
      }
      files.changed('a.ts', { by: 'agent' })
      await vi.advanceTimersByTimeAsync(2000)
      if (file().theirs) files.keepMine('a.ts')
      await vi.advanceTimersByTimeAsync(2000)
      expect(file()).toMatchObject({ dirty: false, theirs: null })
      expect(on.textOf('a.ts')).toBe(file().text)
      const lines = new Set(file().text.split('\n'))
      expect(typed.filter((line) => !lines.has(line))).toEqual([])
    })
  })
})
