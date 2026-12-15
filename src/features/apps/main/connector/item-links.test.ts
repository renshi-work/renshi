import { describe, expect, it } from 'vitest'
import type { AppPageDef } from '../../shared'
import { answerLinks, itemLinks } from './item-links'

const pages: AppPageDef[] = [
  { name: 'Issue', path: '/issues/:key', url: 'https://linear.app/*/issue/:key/*' },
  { name: 'Work item', path: '/items/:id', url: ['{{SITE}}/_workitems/edit/:id', '{{SITE}}/?id=:id'] }
]
const values = { SITE: 'https://dev.acme.com' }
const links = (text: string) => itemLinks(text, pages, values)
const ENG = 'https://linear.app/acme/issue/ENG-12'

describe('itemLinks', () => {
  it("keeps only the addresses of the app's items, each once", () => {
    expect(links(`See ${ENG}/fix-login and ${ENG}/fix-login, not https://linear.app/acme/team/ENG nor https://github.com/a/b/issues/1`)).toEqual([`${ENG}/fix-login`])
    expect(links('nothing here')).toEqual([])
    expect(itemLinks(ENG, undefined, values)).toEqual([])
  })

  it('reads JSON, also escaped within a string', () => {
    expect(links(JSON.stringify({ url: ENG, next: ['https://dev.acme.com/_workitems/edit/4131'] }))).toEqual([ENG, 'https://dev.acme.com/_workitems/edit/4131'])
    expect(links('{"url":"https:\\/\\/linear.app\\/acme\\/issue\\/ENG-12"}')).toEqual([ENG])
    expect(links(JSON.stringify({ text: JSON.stringify({ url: ENG }) }))).toEqual([ENG])
    expect(links(JSON.stringify({ text: `${ENG}\nNext line` }))).toEqual([ENG])
    expect(links('"https://dev.acme.com/?a=1\\u0026id=7"')).toEqual(['https://dev.acme.com/?a=1&id=7'])
  })

  it('leaves out what follows an address in prose, Markdown and lists', () => {
    for (const text of [`${ENG}.`, `(${ENG})`, `[ENG-12](${ENG}), done`, `**${ENG}**`, `<${ENG}>`, `[${ENG}]`, `${ENG}, then`, `<a href="${ENG}">x</a>`, `\`${ENG}\``, `(see ${ENG}).`])
      expect(links(text), text).toEqual([ENG])
    expect(links(`${ENG},https://linear.app/acme/issue/ENG-13`)).toEqual([ENG, 'https://linear.app/acme/issue/ENG-13'])
    expect(links(`${ENG}/a-(b)`)).toEqual([`${ENG}/a-(b)`])
  })

  it('reads an answer made to be slow at once, and no address too long to be an item', () => {
    const started = performance.now()
    expect(links(`${ENG}${')'.repeat(1_500)} ${`https://a.b/${')'.repeat(1_900)} `.repeat(90)}`)).toEqual([ENG])
    expect(links(`https://a.b/${')'.repeat(150_000)} ${ENG}`)).toEqual([ENG])
    expect(links(`${ENG}/${'a'.repeat(2_000)}`)).toEqual([])
    expect(performance.now() - started).toBeLessThan(500)
  })

  it('stops at 50 links, and at 200 KB without taking an address cut in its middle', () => {
    const many = Array.from({ length: 80 }, (_, i) => `https://linear.app/acme/issue/ENG-${i}`)
    expect(links(many.join(' '))).toEqual(many.slice(0, 50))
    const filler = `${ENG} `.padEnd(200_000 - 37, 'x ') + ' '
    expect(links(`${filler}https://linear.app/acme/issue/ENG-345678`)).toEqual([ENG])
  })
})

describe('answerLinks', () => {
  it("reads the answer's texts, else its structured content", () => {
    const structuredContent = { issue: { url: 'https://linear.app/acme/issue/ENG-9' } }
    expect(answerLinks({ content: [{ type: 'text', text: ENG }], structuredContent }, pages, values)).toEqual([ENG])
    expect(answerLinks({ content: [{ type: 'text', text: 'Created.' }], structuredContent }, pages, values)).toEqual(['https://linear.app/acme/issue/ENG-9'])
    expect(answerLinks({ content: [] }, pages, values)).toEqual([])
  })
})
