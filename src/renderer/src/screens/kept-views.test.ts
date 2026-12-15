import { describe, expect, it } from 'vitest'
import { keepView, mountOrder, type KeptView } from './kept-views'

const v = (view: string, installation = 'linear'): KeptView => ({ installation, view })
const all = () => true

describe('keepView', () => {
  it('keeps the last views shown, the one on screen last', () => {
    let kept: KeptView[] = []
    for (const id of ['a', 'b', 'c', 'a']) kept = keepView(kept, v(id), all, 3)
    expect(kept.map((k) => k.view)).toEqual(['b', 'c', 'a'])
    kept = keepView(kept, v('d'), all, 3)
    expect(kept.map((k) => k.view)).toEqual(['c', 'a', 'd'])
  })

  it('keeps them while another screen shows, and drops a view that was removed', () => {
    const kept = [v('a'), v('b')]
    expect(keepView(kept, null, all)).toEqual(kept)
    expect(keepView(kept, null, (k) => k.view !== 'a')).toEqual([v('b')])
  })
})

describe('mountOrder', () => {
  it('keeps each view where it was mounted, new ones after, dropped ones out', () => {
    // Shown a, b, then a again: a stays first (moving its node would reload its iframe).
    expect(mountOrder([v('a'), v('b')], [v('b'), v('a')]).map((k) => k.view)).toEqual(['a', 'b'])
    expect(mountOrder([v('a'), v('b')], [v('a'), v('c'), v('b')]).map((k) => k.view)).toEqual(['a', 'b', 'c'])
    expect(mountOrder([v('a'), v('b'), v('c')], [v('c'), v('a')]).map((k) => k.view)).toEqual(['a', 'c'])
  })
})
