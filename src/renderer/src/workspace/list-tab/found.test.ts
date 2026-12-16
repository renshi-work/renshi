import { describe, expect, it } from 'vitest'
import { foundParts } from './found'

describe('a search result', () => {
  const read = (path: string, query: string) => {
    const mark = (parts: { text: string; hit: boolean }[]) => parts.map((p) => (p.hit ? `[${p.text}]` : p.text)).join('')
    const { name, folder } = foundParts(path, query)
    return [mark(name), mark(folder)]
  }

  it('marks the match in the name first, whatever its case', () => {
    expect(read('src/promo/apply-Promo.ts', 'promo')).toEqual(['apply-[Promo].ts', 'src/promo'])
    expect(read('README.md', 'read')).toEqual(['[READ]ME.md', ''])
  })

  it('marks it along the path otherwise, across the folder and the name', () => {
    expect(read('src/promo/rules.ts', 'promo')).toEqual(['rules.ts', 'src/[promo]'])
    expect(read('src/promo/rules.ts', 'promo/ru')).toEqual(['[ru]les.ts', 'src/[promo]'])
    expect(read('src/promo/rules.ts', 'spr')).toEqual(['rules.ts', 'src/promo'])
  })
})
