import { describe, expect, it } from 'vitest'
import type { GitFile } from '../shared'
import { changeRows } from './change-rows'

const files = ['package.json', 'src/auth/redirect.ts', 'src/auth/session.ts', 'src/routes/login.tsx', 'docs/guides/pay/cards.md'].map(
  (path): GitFile => ({ path, status: 'modified', staged: false })
)
const show = (closed: string[] = []) =>
  changeRows(files, new Set(closed)).map((r) => `${'  '.repeat(r.depth)}${r.kind === 'folder' ? `${r.open ? 'v' : '>'} ${r.name} (${r.files.length})` : r.name}`)

describe('the changed files under their folders', () => {
  it('puts folders first, and one that only holds another on its row', () => {
    expect(show()).toEqual([
      'v docs/guides/pay (1)',
      '  cards.md',
      'v src (3)',
      '  v auth (2)',
      '    redirect.ts',
      '    session.ts',
      '  v routes (1)',
      '    login.tsx',
      'package.json'
    ])
  })

  it('leaves out what a closed folder holds, which still counts its files', () => {
    expect(show(['src', 'docs/guides/pay'])).toEqual(['> docs/guides/pay (1)', '> src (3)', 'package.json'])
  })
})
