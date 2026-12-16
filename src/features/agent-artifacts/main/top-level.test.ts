import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MAX_FILE } from '../../files/main'
import { headingIn, isLeftover, readStart, shownBy, TopLevel } from './top-level'

describe('the top of the artifacts folder', () => {
  it('leaves out what nobody wrote to be read', () => {
    for (const name of ['.DS_Store', '.plan.md.swp', 'Thumbs.db', 'desktop.ini', '~$plan.docx', 'plan.md~', 'plan.md.tmp', 'plan.md.tmp.8123.1765', 'data.csv.part']) expect(isLeftover(name), name).toBe(true)
    for (const name of ['plan.md', 'data.csv', 'Makefile', 'tmp.json', 'parts.csv', 'a.template.ts']) expect(isLeftover(name), name).toBe(false)
  })

  it('finds the files a document shows from beside it, however it writes them', () => {
    const markdown = [
      '![a](a.png) and ![b](./B%20b.PNG "title") and ![c](<c c.webp>)',
      '<img alt="x" src="d.gif" width="3"> <video poster=\'p.jpg\' src="v.mp4"></video>',
      '![ref][shot]',
      '',
      '[shot]: e.png',
      '![no](https://x.test/f.png) ![no](media/g.png) ![no](../h.png) [a link](i.png)'
    ].join('\n')
    expect(shownBy(markdown)).toEqual(['a.png', 'b b.png', 'c c.webp', 'd.gif', 'p.jpg', 'v.mp4', 'e.png'])
  })

  it('reads markdown made to be slow in a time that grows with its length', () => {
    // With a pattern that looks to the end of the text from each start, each of these takes minutes.
    for (const piece of ['![', '![a', '[a\n', '[a]:<\n', '![](<) ', '![](<a ', 'src=" src=\'']) {
      const text = piece.repeat(400_000 / piece.length)
      const started = performance.now()
      shownBy(text)
      expect(performance.now() - started, piece).toBeLessThan(2000)
    }
  })

  it('reads the first part of a document only', () => {
    const dir = mkdtempSync(join(tmpdir(), 'renshi-top-level-'))
    const path = join(dir, 'a.md')
    writeFileSync(path, `![a](a.png)\n${'x'.repeat(MAX_FILE)}\n![b](b.png)\n`)
    expect(readStart(path).length).toBe(MAX_FILE)
    expect(new TopLevel().listed(dir, ['a.md', 'a.png', 'b.png'])).toEqual(['a.md', 'b.png'])
    rmSync(dir, { recursive: true })
  })

  it('takes the title from the first heading, without its closing marks', () => {
    expect(headingIn('text\n# The plan ##  \n# Other')).toBe('The plan')
    expect(headingIn('## Second level\n#Tag')).toBeUndefined()
    expect(headingIn('# \n')).toBeUndefined()
  })
})
