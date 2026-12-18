import { expect, it } from 'vitest'
import { nameSelection } from './name-field'

it('selects a file\'s name up to its extension, all of a dot file, a file without one or a folder', () => {
  expect(nameSelection('theme.css', false)).toEqual([0, 5])
  expect(nameSelection('archive.tar.gz', false)).toEqual([0, 11])
  expect(nameSelection('.env', false)).toEqual([0, 4])
  expect(nameSelection('Makefile', false)).toEqual([0, 8])
  expect(nameSelection('a.b', true)).toEqual([0, 3])
})
