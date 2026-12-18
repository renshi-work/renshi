import { expect, it } from 'vitest'
import { nameSelection, wentElsewhere } from './name-field'

it('selects a file\'s name up to its extension, all of a dot file, a file without one or a folder', () => {
  expect(nameSelection('theme.css', false)).toEqual([0, 5])
  expect(nameSelection('archive.tar.gz', false)).toEqual([0, 11])
  expect(nameSelection('.env', false)).toEqual([0, 4])
  expect(nameSelection('Makefile', false)).toEqual([0, 8])
  expect(nameSelection('a.b', true)).toEqual([0, 3])
})

it('tells a field left for another row or button from one ended by a key or a click on empty space', () => {
  expect(wentElsewhere(new EventTarget())).toBe(true)
  expect(wentElsewhere(null)).toBe(false)
})
