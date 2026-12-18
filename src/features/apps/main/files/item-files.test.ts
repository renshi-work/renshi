import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { copyItemFiles, ITEM_FILES, moveItemFiles, planItemFiles } from './item-files'

let root: string
let data: string
const put = (path: string, text = path) => {
  const at = join(data, path)
  mkdirSync(dirname(at), { recursive: true })
  writeFileSync(at, text)
  return at
}
const big = (path: string, bytes: number) => truncateSync(put(path), bytes)
const plan = (item: Parameters<typeof planItemFiles>[0]) => planItemFiles(item, [{ data }])

beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'renshi-item-files-')))
  data = join(root, 'linear-1', 'files')
  mkdirSync(data, { recursive: true })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe("an item's files", () => {
  it('copies them under names of their own, a picture that is one of them once', () => {
    put('1/shot.png')
    put('2/Shot.png')
    put('out.log')
    const dir = join(root, 'item')
    const { kept, leftOut } = copyItemFiles(dir, plan({ files: ['1/shot.png', join(data, '2', 'Shot.png'), 'out.log', 'out.log'], image: '1/shot.png' }))
    expect(kept).toEqual({ files: ['files/shot.png', 'files/Shot-2.png', 'files/out.log'], image: 'files/shot.png' })
    expect(leftOut).toBeUndefined()
    expect(readdirSync(join(dir, 'files'))).toHaveLength(3)
    expect(readFileSync(join(dir, 'files', 'Shot-2.png'), 'utf8')).toBe('2/Shot.png')
    const to = join(root, 'taken')
    moveItemFiles(dir, to)
    expect(readdirSync(join(to, 'files'))).toHaveLength(3)
  })

  it('makes no folder for an item without files', () => {
    const dir = join(root, 'item')
    expect(copyItemFiles(dir, plan({}))).toEqual({ kept: {} })
    expect(() => readdirSync(dir)).toThrow()
  })

  it('leaves out what is not there, not its own or too big, and says it', () => {
    put('ok.log')
    big('huge.webm', ITEM_FILES.bytes + 1)
    big('shot.png', ITEM_FILES.image + 1)
    writeFileSync(join(root, 'linear-1', 'data.sqlite'), 'x')
    const { kept, leftOut } = copyItemFiles(join(root, 'item'), plan({ files: ['ok.log', 'gone.log', '../data.sqlite', 'huge.webm', 'data:image/png;base64,AA'], image: 'shot.png' }))
    expect(kept).toEqual({ files: ['files/ok.log'] })
    expect(leftOut).toEqual([
      'gone.log: There is no file “gone.log”.',
      "data.sqlite: “../data.sqlite” is not one of this app's files.",
      'huge.webm: it is over 50 MB.',
      expect.stringContaining('not an address'),
      'shot.png: its picture is 8 MB at most.'
    ])
    expect(plan({ image: 'ok.log' }).leftOut).toEqual(['ok.log: its picture is a png, a jpeg, a gif or a webp.'])
  })

  it('takes ten files and 100 MB in all', () => {
    const names = Array.from({ length: 12 }, (_, i) => `${i}.log`)
    for (const name of names) put(name)
    expect(plan({ files: names })).toMatchObject({ files: names.slice(0, 10).map((n) => `files/${n}`), leftOut: ['10.log: an item brings 10 files at most.', '11.log: an item brings 10 files at most.'] })
    for (const name of ['a', 'b', 'c']) big(`${name}.zip`, 45 * 1024 * 1024)
    expect(plan({ files: ['a.zip', 'b.zip', 'c.zip'] }).leftOut).toEqual(['c.zip: the files are over 100 MB together.'])
  })

  it("finds a file in the session its page showed in, or in the chat's own", () => {
    const at = (id: string) => {
      const files = join(root, id)
      const app = join(files, 'apps', 'linear-1')
      mkdirSync(app, { recursive: true })
      writeFileSync(join(app, `${id}.log`), id)
      return { data, session: { folder: root, files, app } }
    }
    const [from, to] = [at('s1'), at('s2')]
    expect(planItemFiles({ files: [join(from.session.app, 's1.log'), join(to.session.app, 's2.log')] }, [from, to]).files).toEqual(['files/s1.log', 'files/s2.log'])
    expect(planItemFiles({ files: [join(from.session.app, 's1.log')] }, [to]).files).toEqual([])
  })
})
