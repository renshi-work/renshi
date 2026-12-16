import { describe, expect, it } from 'vitest'
import { loadHighlighter, sameGrammarState, type CodeHighlighter } from '@/lib/highlighter'
import { LineStates } from './line-states'

/** A grammar of block comments: a line ends inside one ('in') or not ('out'). */
const end = (text: string, start = 'out') => {
  const open = text.lastIndexOf('/*')
  const close = text.lastIndexOf('*/')
  return open < 0 && close < 0 ? start : open > close ? 'in' : 'out'
}

function colour(states: LineStates<string>, text: string[]): number[] {
  const lines: number[] = []
  for (let n = states.next(); n >= 0; n = states.next()) {
    lines.push(n)
    states.done(n, end(text[n], states.start(n)))
  }
  return lines
}

describe('LineStates', () => {
  const open = (text: string[]) => {
    const states = new LineStates<string>(text.length, (a, b) => a === b)
    colour(states, text)
    return states
  }

  it('colours every line once', () => {
    const states = new LineStates<string>(3, (a, b) => a === b)
    expect(colour(states, ['a', 'b', 'c'])).toEqual([0, 1, 2])
    expect(states.next()).toBe(-1)
  })

  it('stops at the edited line when it ends as before', () => {
    const states = open(['a', 'b', 'c'])
    states.replace(1, 1, 1)
    expect(colour(states, ['a', 'B', 'c'])).toEqual([1])
  })

  it('goes on as far as the edit changes things', () => {
    const states = open(['a', 'b', 'c */', 'd'])
    states.replace(0, 1, 1)
    expect(colour(states, ['a /*', 'b', 'c */', 'd'])).toEqual([0, 1, 2])
  })

  it('follows lines added and removed', () => {
    const states = open(['a', 'b', 'c'])
    states.replace(1, 1, 3)
    expect(colour(states, ['a', 'b1', 'b2 /*', 'b3 */', 'c'])).toEqual([1, 2, 3])
    states.replace(2, 2, 1)
    expect(colour(states, ['a', 'b1', 'b2 /*', 'c'])).toEqual([2, 3])
  })

  it('takes an edit while earlier lines still wait', () => {
    const text = ['/*', 'b', 'c', 'd']
    const states = new LineStates<string>(4, (a, b) => a === b)
    states.done(0, end(text[0]))
    states.replace(2, 1, 2)
    expect(colour(states, ['/*', 'b', 'c1', 'c2', 'd'])).toEqual([1, 2, 3, 4])
  })
})

describe("the app's highlighter, a line at a time", () => {
  const code = ['/** doc', ' * more */', 'const a = `x ${b', '} y`', '', 'export function f() { return "z" }']

  const paint = (highlighter: CodeHighlighter, text: string[]) => {
    let state: ReturnType<CodeHighlighter['tokenizeLine']>['state'] | undefined
    return text.map((line) => {
      const result = highlighter.tokenizeLine(line, state)
      state = result.state
      return result
    })
  }

  it('gives the colours of the whole text', async () => {
    const highlighter = (await loadHighlighter('typescript'))!
    const whole = highlighter.highlight(code.join('\n')).lines
    const lines = paint(highlighter, code)
    lines.forEach(({ pieces }, i) => {
      const nodes = whole[i] as unknown as { props: { style: Record<string, string>; children: string } }[]
      expect(pieces).toEqual(nodes.map((n) => ({ length: n.props.children.length, style: n.props.style })))
    })
  })

  it('tells when a line ends as another did', async () => {
    const highlighter = (await loadHighlighter('typescript'))!
    const [inComment, after] = paint(highlighter, code)
    const [again] = paint(highlighter, ['/** other'])
    const [plain] = paint(highlighter, ['const b = 1'])
    expect(sameGrammarState(inComment.state, again.state)).toBe(true)
    expect(sameGrammarState(after.state, plain.state)).toBe(true)
    expect(sameGrammarState(inComment.state, after.state)).toBe(false)
  })
})
