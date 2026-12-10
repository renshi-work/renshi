import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { knownSelectors, pruneKnownRules } from './css'

// Stand-ins for the CSSOM classes Node has not: enough for instanceof and deleteRule.
class Group {
  cssRules: unknown[]
  constructor(rules: unknown[]) {
    this.cssRules = rules
  }
  deleteRule(i: number) {
    this.cssRules.splice(i, 1)
  }
}
class Layer extends Group {
  constructor(
    public name: string,
    rules: unknown[]
  ) {
    super(rules)
  }
}
class Style {
  constructor(public selectorText: string) {}
}
beforeAll(() => {
  vi.stubGlobal('CSSGroupingRule', Group)
  vi.stubGlobal('CSSLayerBlockRule', Layer)
  vi.stubGlobal('CSSStyleRule', Style)
})
afterAll(() => vi.unstubAllGlobals())

const selectors = (g: Group): unknown[] => g.cssRules.map((r) => (r instanceof Group ? selectors(r) : (r as Style).selectorText))

describe('pruneKnownRules', () => {
  it("drops the utilities Renshi's sheets define already, in groups too, and leaves the other layers alone", () => {
    const sheet = new Group([
      new Layer('theme', [new Style('.hidden')]),
      new Layer('utilities', [new Style('.hidden'), new Style('.app-own'), new Group([new Style('.md\\:block'), new Style('.app-wide')])]),
      new Style('.flex')
    ])
    pruneKnownRules(sheet as unknown as CSSStyleSheet, new Set(['.hidden', '.md\\:block', '.flex']))
    expect(selectors(sheet)).toEqual([['.hidden'], ['.app-own', ['.app-wide']]])
  })
})

describe('knownSelectors', () => {
  const sheet = (owner: Record<string, unknown>, ...rules: string[]) => Object.assign(new Group(rules.map((r) => new Style(r))), { ownerNode: { hasAttribute: (name: string) => name in owner } })

  it("counts only Renshi's sheets, never an app's (its next build would lose the classes the last one had)", () => {
    const renshi = sheet({}, '.flex')
    const app = sheet({ 'data-renshi-app-css': '' }, '.app-own')
    expect([...knownSelectors({ styleSheets: [renshi, app] } as unknown as Document)]).toEqual(['.flex'])
  })

  it("works Renshi's selectors out once while its sheets stay the same", () => {
    const renshi = sheet({}, '.flex')
    const doc = { styleSheets: [renshi] } as unknown as Document
    const first = knownSelectors(doc)
    expect(knownSelectors(doc)).toBe(first)
    const more = sheet({}, '.grid')
    expect([...knownSelectors({ styleSheets: [renshi, more] } as unknown as Document)]).toEqual(['.flex', '.grid'])
  })
})
