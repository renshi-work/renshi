import { describe, expect, it } from 'vitest'
import { isFileLink } from '@/lib/file-links'
import { linkedPaths } from './links'

describe('links between files', () => {
  it('are the addresses without a scheme', () => {
    for (const href of ['docs/a.md', './a.md', 'a.ts:14', '../b/c.ts#L4', '/repo/a.md', 'C:\\\\repo\\\\a.md']) expect(isFileLink(href), href).toBe(true)
    for (const href of ['https://x.test/a.md', '//x.test/a', '#rules', 'mailto:a@x.test', 'javascript:alert(1)', 'file:///etc/passwd', '', undefined]) expect(isFileLink(href), href).toBe(false)
  })

  it('are looked for from the document, then from the top of the project', () => {
    const at = { from: 'docs/guide', root: '/repo' }
    expect(linkedPaths('../checkout.md#rules', at)).toEqual(['docs/checkout.md'])
    expect(linkedPaths('src/promo/apply.ts:14', at)).toEqual(['docs/guide/src/promo/apply.ts', 'src/promo/apply.ts'])
    expect(linkedPaths('a%20b.md?x', { from: '', root: '/repo' })).toEqual(['a b.md'])
    expect(linkedPaths('100%.md', { from: '', root: '/repo' })).toEqual(['100%.md'])
  })

  it('never leave the project', () => {
    const at = { from: 'docs', root: '/repo/' }
    expect(linkedPaths('/repo/src/a.ts', at)).toEqual(['src/a.ts'])
    for (const href of ['/repository/a.ts', '/etc/passwd', '../../x.md', 'C:/x.md', '%2e%2e/%2e%2e/x.md']) expect(linkedPaths(href, at), href).toEqual([])
  })
})
