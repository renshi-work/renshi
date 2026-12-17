import { describe, expect, it } from 'vitest'
import type { Mark, TestCase } from '../types'
import { chipValue, filterName, filterValues, foldAll, foldedAtFirst, kept, NO_FILTERS, resultOf, rowsOf, tickState, treeOf, walk } from './tree'

const test = (file: string, title: string, describes: string[] = [], tags: string[] = []): TestCase => ({
  id: `${file}>${[...describes, title].join('>')}`,
  title,
  describes,
  file,
  line: 1,
  tags,
  projects: []
})

// The shop of the boards.
const SHOP = [
  test('tests/checkout/payment/card.spec.ts', 'Pays with a card', [], ['smoke']),
  test('tests/checkout/payment/card.spec.ts', 'Refuses an expired card'),
  test('tests/checkout/payment/discount.spec.ts', 'Applies a discount code', ['In the basket'], ['discount']),
  test('tests/checkout/payment/discount.spec.ts', 'Refuses a code that has ended', ['In the basket'], ['discount']),
  test('tests/checkout/payment/discount.spec.ts', 'Shows the discount on the receipt', ['At payment'], ['discount']),
  test('tests/checkout/delivery.spec.ts', 'Picks a collection point'),
  test('tests/checkout/delivery.spec.ts', 'Shows free delivery over €50'),
  test('tests/login/login.spec.ts', 'Signs in with email and password', [], ['smoke']),
  test('tests/login/login.spec.ts', 'Keeps the discount after signing in', [], ['discount']),
  test('tests/search/search.spec.ts', 'Finds a product by name', [], ['smoke'])
]
const lines = (nodes: ReturnType<typeof treeOf>) => [...walk(nodes)].map((n) => `${'  '.repeat(n.depth)}${n.label.join(' / ')}`)

describe('the tree', () => {
  it('nests folders, files, groups and tests, leaves out the shared folder and joins a level with a single one under it', () => {
    expect(lines(treeOf(SHOP))).toEqual([
      'checkout',
      '  payment',
      '    card.spec.ts',
      '      Pays with a card',
      '      Refuses an expired card',
      '    discount.spec.ts',
      '      In the basket',
      '        Applies a discount code',
      '        Refuses a code that has ended',
      '      At payment',
      '        Shows the discount on the receipt',
      '  delivery.spec.ts',
      '    Picks a collection point',
      '    Shows free delivery over €50',
      'login / login.spec.ts',
      '  Signs in with email and password',
      '  Keeps the discount after signing in',
      'search / search.spec.ts',
      '  Finds a product by name'
    ])
  })

  it('joins more levels when a search leaves fewer, and keeps the folders of the whole list', () => {
    const found = kept(SHOP, 'discount', NO_FILTERS, {})
    expect(lines(treeOf(found, SHOP))).toEqual([
      'checkout / payment / discount.spec.ts',
      '  In the basket',
      '    Applies a discount code',
      '    Refuses a code that has ended',
      '  At payment',
      '    Shows the discount on the receipt',
      'login / login.spec.ts',
      '  Keeps the discount after signing in'
    ])
  })

  it('knows the tests under each level, and its path for Show in Files', () => {
    const [checkout] = treeOf(SHOP)
    expect(checkout).toMatchObject({ kind: 'folder', path: 'tests/checkout', ids: { length: 7 } })
    expect(treeOf(SHOP)[1]).toMatchObject({ kind: 'file', path: 'tests/login/login.spec.ts', label: ['login', 'login.spec.ts'] })
  })
})

describe('folding', () => {
  const failed: Record<string, Mark> = { [SHOP[2].id]: { verdict: 'failed', batch: 1 } }

  it('starts open under 50 tests, folded from 50 but where something failed', () => {
    const nodes = treeOf(SHOP)
    expect(rowsOf(nodes, {}, (n) => foldedAtFirst(n, SHOP.length, failed))).toHaveLength(19)
    const many = rowsOf(nodes, {}, (n) => foldedAtFirst(n, 300, failed)).map((r) => r.node.label.join(' / '))
    expect(many).toEqual(['checkout', 'payment', 'card.spec.ts', 'discount.spec.ts', 'In the basket', 'Applies a discount code', 'Refuses a code that has ended', 'At payment', 'delivery.spec.ts', 'login / login.spec.ts', 'search / search.spec.ts'])
  })

  it('follows what the person folded, and folds everything at once', () => {
    const nodes = treeOf(SHOP)
    const rows = rowsOf(nodes, { 'd:tests/checkout': true }, () => false)
    expect(rows[0]).toMatchObject({ folded: true })
    expect(rows[1].node.label).toEqual(['login', 'login.spec.ts'])
    expect(rowsOf(nodes, foldAll(nodes), () => false)).toHaveLength(3)
  })
})

describe('search and filters', () => {
  const marks: Record<string, Mark> = {
    [SHOP[0].id]: { verdict: 'passed', batch: 2 },
    [SHOP[1].id]: { verdict: 'passed', batch: 1, before: true },
    [SHOP[2].id]: { verdict: 'failed', batch: 2 },
    [SHOP[3].id]: { verdict: 'flaky', batch: 2 }
  }

  it('matches every word in the groups, title, file or tags', () => {
    expect(kept(SHOP, 'discount basket', NO_FILTERS, {}).map((t) => t.title)).toEqual(['Applies a discount code', 'Refuses a code that has ended'])
    expect(kept(SHOP, '@smoke', NO_FILTERS, {})).toHaveLength(3)
    expect(kept(SHOP, 'login.spec', NO_FILTERS, {})).toHaveLength(2)
  })

  it('adds up the values of a filter and narrows with each filter', () => {
    expect(kept(SHOP, '', { ...NO_FILTERS, tag: ['smoke', 'discount'] }, {})).toHaveLength(7)
    expect(kept(SHOP, '', { ...NO_FILTERS, tag: ['smoke', 'discount'], folder: ['checkout'] }, {})).toHaveLength(4)
    expect(kept(SHOP, '', { ...NO_FILTERS, folder: ['checkout/payment'] }, {})).toHaveLength(5)
    expect(kept(SHOP, '', { ...NO_FILTERS, result: ['failed', 'before'] }, marks).map((t) => t.title)).toEqual(['Refuses an expired card', 'Applies a discount code'])
  })

  it('says each test’s result as the signs do', () => {
    expect(resultOf({}, marks[SHOP[1].id])).toBe('before')
    expect(resultOf({ skipped: true })).toBe('skipped')
    expect(resultOf({}, { verdict: 'running' })).toBe('not-run')
  })

  it('counts each value, every folder with its path', () => {
    expect(filterValues('folder', SHOP, {})).toEqual([
      { value: 'checkout', label: 'checkout', count: 7 },
      { value: 'checkout/payment', label: 'checkout / payment', count: 5 },
      { value: 'login', label: 'login', count: 2 },
      { value: 'search', label: 'search', count: 1 }
    ])
    expect(filterValues('result', SHOP, marks).filter((v) => v.count)).toEqual([
      { value: 'failed', label: 'Failed', count: 1 },
      { value: 'flaky', label: 'Passed on a second try', count: 1 },
      { value: 'passed', label: 'Passed', count: 1 },
      { value: 'before', label: 'Passed before a change', count: 1 },
      { value: 'not-run', label: 'Not run', count: 6 }
    ])
  })

  it('names a chip, and a batch started from one filter alone', () => {
    expect(chipValue('tag', ['discount', 'smoke'])).toBe('@discount +1')
    expect(chipValue('folder', ['orders/returns'])).toBe('orders / returns')
    expect(filterName('', { ...NO_FILTERS, tag: ['discount'] })).toBe('Tag @discount')
    expect(filterName('', { ...NO_FILTERS, result: ['failed'] })).toBe('Result Failed')
    expect(filterName('card', { ...NO_FILTERS, tag: ['discount'] })).toBeUndefined()
    expect(filterName('', { ...NO_FILTERS, tag: ['discount', 'smoke'] })).toBeUndefined()
  })

  it('ticks a level when all its tests are, with a dash when some are', () => {
    const [checkout] = treeOf(SHOP)
    expect(tickState(checkout.ids, new Set())).toBe(false)
    expect(tickState(checkout.ids, new Set([SHOP[0].id]))).toBe('indeterminate')
    expect(tickState(checkout.ids, new Set(checkout.ids))).toBe(true)
  })
})
