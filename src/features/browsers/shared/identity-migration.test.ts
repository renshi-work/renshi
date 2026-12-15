import { describe, expect, it } from 'vitest'
import { historyFolderName, lastUseByProject } from './identity-migration'

describe('lastUseByProject', () => {
  it('takes the latest visit per project, skipping retitles and broken lines', () => {
    const jsonl = [
      JSON.stringify({ id: '1', at: 100, url: 'https://a', title: '', project: '/a' }),
      JSON.stringify({ id: '2', at: 300, url: 'https://a', title: '', project: '/b' }),
      JSON.stringify({ id: '1', title: 'Retitled' }),
      '{not json',
      '',
      JSON.stringify({ id: '3', at: 200, url: 'https://a', title: '', project: '/a' }),
      JSON.stringify({ id: '4', at: 50, url: 'https://a', title: '', project: '/b' }),
      JSON.stringify(['an', 'array'])
    ].join('\n')
    expect(lastUseByProject(jsonl)).toEqual({ '/a': 200, '/b': 300 })
  })

  it('reads nothing from an empty history', () => {
    expect(lastUseByProject('')).toEqual({})
  })
})

describe('historyFolderName', () => {
  it('keeps ids and replaces what a folder name should not hold', () => {
    expect(historyFolderName('private')).toBe('private')
    expect(historyFolderName('1b2c-3d.x')).toBe('1b2c-3d.x')
    expect(historyFolderName('a/b c')).toBe('a_b_c')
  })
})
