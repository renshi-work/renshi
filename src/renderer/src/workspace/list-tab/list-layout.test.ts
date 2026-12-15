import { describe, expect, it } from 'vitest'
import { listChoiceText, listLayout, listToggle, parseListChoice, type ListChoice } from './list-layout'

const doc = { folder: false }
const folder = { folder: true }
const side: ListChoice = { layout: 'tree', hidden: false }

describe('the saved list layout', () => {
  it('reads what earlier versions saved, and a hidden list keeps its side', () => {
    expect(parseListChoice(null)).toEqual(side)
    expect(parseListChoice('tree')).toEqual(side)
    expect(parseListChoice('strip')).toEqual({ layout: 'strip', hidden: false })
    expect(parseListChoice('nonsense')).toEqual(side)
    for (const layout of ['tree', 'strip'] as const) {
      for (const hidden of [true, false]) expect(parseListChoice(listChoiceText({ layout, hidden }))).toEqual({ layout, hidden })
    }
  })
})

describe('what a list tab shows', () => {
  it('a lone document has no list, so nothing to move or hide, whatever was saved', () => {
    for (const saved of [side, { layout: 'strip', hidden: true } as const]) {
      for (const narrow of [true, false]) expect(listLayout({ saved, narrow, items: [doc] })).toEqual({ shape: 'single', toggle: false })
    }
  })

  it('a lone folder or several items show the list where it was put, or the open item alone once hidden', () => {
    expect(listLayout({ saved: side, narrow: false, items: [folder] })).toEqual({ shape: 'tree', toggle: true })
    expect(listLayout({ saved: { layout: 'strip', hidden: false }, narrow: false, items: [doc, doc] })).toEqual({ shape: 'strip', toggle: true })
    expect(listLayout({ saved: { layout: 'strip', hidden: true }, narrow: false, items: [doc, doc] })).toEqual({ shape: 'hidden', toggle: true })
  })

  it('a narrow workspace always has the strip, also when the list was hidden in a wide one', () => {
    expect(listLayout({ saved: { layout: 'tree', hidden: true }, narrow: true, items: [doc, doc] })).toEqual({ shape: 'strip', toggle: false })
  })
})

describe('the shortcut', () => {
  it('moves the list of Artifacts and Uploads, or brings a hidden one back', () => {
    expect(listToggle('items', { items: side, filesHidden: true })).toBe('top')
    expect(listToggle('items', { items: { layout: 'strip', hidden: false }, filesHidden: false })).toBe('side')
    expect(listToggle('items', { items: { layout: 'strip', hidden: true }, filesHidden: false })).toBe('show')
  })

  it('hides and shows the one of Files, which has no other place', () => {
    expect(listToggle('files', { items: { layout: 'strip', hidden: true }, filesHidden: false })).toBe('hide')
    expect(listToggle('files', { items: side, filesHidden: true })).toBe('show')
  })
})
