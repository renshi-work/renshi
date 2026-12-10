import { describe, expect, it } from 'vitest'
import { keepView, type KeptView } from './kept-views'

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
