import { describe, expect, it } from 'vitest'
import { findItems } from './item-found'

const entry = (path: string, type: 'file' | 'dir' = 'file') => ({ path, type, size: 0, updatedAt: 0 })
const items = [
  { id: 'bills', title: 'Upcoming bills: BFF-05 update', folder: true },
  { id: 'plan', title: 'Contract end rule: test plan', folder: false },
  { id: 'api', title: 'API contract review', folder: true },
  { id: 'late', title: 'Not listed yet', folder: true }
]
const listings: Record<string, ReturnType<typeof entry>[] | null> = {
  bills: [entry('01-bff-05-timeline-builder.md'), entry('02-tt-23193-comment.md'), entry('media', 'dir'), entry('media/bff-chart.png')],
  api: [entry('bff-contract-review.md')],
  late: null
}
const find = (query: string) => findItems(items, (id) => ({ entries: listings[id] ?? null }), query)

describe('a search of the Artifacts or Uploads list', () => {
  it('finds item titles and the files of listed folders, best first, with where each one is', () => {
    expect(find('bff')).toEqual([
      { key: 'f:bills/media/bff-chart.png', id: 'bills', path: 'media/bff-chart.png', name: 'bff-chart.png', where: 'Upcoming bills: BFF-05 update/media' },
      { key: 'f:api/bff-contract-review.md', id: 'api', path: 'bff-contract-review.md', name: 'bff-contract-review.md', where: 'API contract review' },
      { key: 'a:bills', id: 'bills', name: 'Upcoming bills: BFF-05 update', where: '' },
      { key: 'f:bills/01-bff-05-timeline-builder.md', id: 'bills', path: '01-bff-05-timeline-builder.md', name: '01-bff-05-timeline-builder.md', where: 'Upcoming bills: BFF-05 update' }
    ])
  })

  it('never offers a folder inside an item', () => {
    expect(find('media').map((h) => h.key)).toEqual([])
  })

  it('ranks a name that starts with the query before one that holds it', () => {
    expect(find('contract').map((h) => h.key)).toEqual(['a:plan', 'a:api', 'f:api/bff-contract-review.md'])
  })

  it('skips the folders not listed yet, and finds nothing for no hit or no query', () => {
    expect(find('listed').map((h) => h.key)).toEqual(['a:late'])
    expect(find('zzz')).toEqual([])
    expect(find('  ')).toEqual([])
  })
})
