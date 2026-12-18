import { describe, expect, it } from 'vitest'
import { listChoiceText, listLayout, listToggle, parseListChoice, type ListChoice } from './list-layout'

const doc = { folder: false }
const folder = { folder: true }
const side: ListChoice = { layout: 'tree', hidden: false }
const hidden: ListChoice = { layout: 'tree', hidden: true }

describe('the saved list layout', () => {
  it('reads what earlier versions saved: the strip on top is now the list on the side, hidden or not', () => {
    expect(parseListChoice(null)).toEqual(side)
    expect(parseListChoice('tree')).toEqual(side)
    expect(parseListChoice('strip')).toEqual(side)
    expect(parseListChoice('strip:hidden')).toEqual(hidden)
    expect(parseListChoice('nonsense')).toEqual(side)
    for (const choice of [side, hidden]) expect(parseListChoice(listChoiceText(choice))).toEqual(choice)
    expect(listChoiceText(hidden)).toBe('tree:hidden')
  })
})

describe('what a list tab shows', () => {
  it('a lone document has no list, so nothing to hide, whatever was saved', () => {
    for (const saved of [side, hidden]) {
      for (const narrow of [true, false]) expect(listLayout({ saved, narrow, items: [doc] })).toEqual({ shape: 'single', toggle: false })
    }
  })

  it('a lone folder or several items show the list on the side, or the open item alone once hidden', () => {
    expect(listLayout({ saved: side, narrow: false, items: [folder] })).toEqual({ shape: 'tree', toggle: true })
    expect(listLayout({ saved: side, narrow: false, items: [doc, doc] })).toEqual({ shape: 'tree', toggle: true })
    expect(listLayout({ saved: hidden, narrow: false, items: [doc, doc] })).toEqual({ shape: 'hidden', toggle: true })
  })

  it('a narrow workspace always has the list (stacked), also when it was hidden in a wide one, with no menu', () => {
    for (const saved of [side, hidden]) expect(listLayout({ saved, narrow: true, items: [doc, doc] })).toEqual({ shape: 'tree', toggle: false })
  })
})

describe('the shortcut', () => {
  it('hides the list of Artifacts and Uploads, or brings it back', () => {
    expect(listToggle('items', { items: side, filesHidden: true })).toBe('hide')
    expect(listToggle('items', { items: hidden, filesHidden: false })).toBe('show')
  })

  it('hides and shows the one of Files on its own', () => {
    expect(listToggle('files', { items: hidden, filesHidden: false })).toBe('hide')
    expect(listToggle('files', { items: side, filesHidden: true })).toBe('show')
  })
})
