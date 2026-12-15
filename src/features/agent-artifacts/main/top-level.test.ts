import { describe, expect, it } from 'vitest'
import { isLeftover, shownBy } from './top-level'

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
})
