import { expect, it } from 'vitest'
import { nameSelection, wentElsewhere } from './name-field'

it('selects a file\'s name up to its extension, all of a dot file, a file without one or a folder', () => {
  expect(nameSelection('theme.css', false)).toEqual([0, 5])
  expect(nameSelection('archive.tar.gz', false)).toEqual([0, 11])
  expect(nameSelection('.env', false)).toEqual([0, 4])
  expect(nameSelection('Makefile', false)).toEqual([0, 8])
  expect(nameSelection('a.b', true)).toEqual([0, 3])
})

it('tells a click elsewhere from the field still holding the keyboard or nothing holding it', () => {
  const body = { hasAttribute: () => false }
  const field = { hasAttribute: (name: string) => name === 'data-name-field' }
  const row = { hasAttribute: () => false }
  expect(wentElsewhere(row, body)).toBe(true)
  expect(wentElsewhere(field, body)).toBe(false)
  expect(wentElsewhere(body, body)).toBe(false)
  expect(wentElsewhere(null, body)).toBe(false)
})
