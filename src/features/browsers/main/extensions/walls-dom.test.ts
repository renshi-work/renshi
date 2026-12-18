import { describe, expect, it } from 'vitest'
import { ExtensionUiMarker, findExtensionUi, sheetRules, SHOT_ATTRIBUTE, SHOT_REFUSAL, SNAPSHOT_REFUSAL, WALL_ATTRIBUTE, withFreshWalls, withoutExtensionUi, type ShotPage } from './walls-dom'

const VAULT = 'a'.repeat(32)
const DARK = 'b'.repeat(32)
const at = (id: string, file: string) => `chrome-extension://${id}/${file}`

/** A login page: Fake Vault's icon in a closed shadow root, its menu iframe, Dark's style in a shadow root, a site frame. */
function loginPage(marked = new Map<number, string>()) {
  const attrs = (id: number, list: string[]) => (marked.has(id) ? [...list, marked.get(id)!, ''] : list)
  return {
    nodeId: 1,
    backendNodeId: 100,
    nodeName: '#document',
    children: [
      {
        nodeId: 2,
        nodeName: 'BODY',
        attributes: [],
        children: [
          { nodeId: 3, nodeName: 'INPUT', attributes: ['id', 'username'] },
          { nodeId: 4, nodeName: 'DIV', attributes: attrs(4, ['data-fakevault-icon', '']), shadowRoots: [{ nodeId: 5, nodeName: '#document-fragment', children: [{ nodeId: 6, nodeName: 'IMG', attributes: ['src', at(VAULT, 'icon.svg')] }] }] },
          { nodeId: 7, nodeName: 'IFRAME', attributes: attrs(7, ['src', at(VAULT, 'menu.html')]), frameId: 'menu' },
          { nodeId: 8, nodeName: 'DARK-HOST', attributes: attrs(8, []), shadowRoots: [{ nodeId: 9, nodeName: '#document-fragment', children: [{ nodeId: 10, nodeName: 'STYLE', children: [{ nodeId: 11, nodeType: 3, nodeName: '#text', nodeValue: `.x { background: url(${at(DARK, 'bg.png')}) }` }] }] }] },
          { nodeId: 12, nodeName: 'IFRAME', attributes: ['src', 'https://pay.test/'], frameId: 'pay', contentDocument: { nodeId: 13, backendNodeId: 130, nodeName: '#document', children: [{ nodeId: 14, nodeName: 'SPAN', attributes: attrs(14, ['style', `background:url(${at(VAULT, 'i.png')})`]) }] } }
        ]
      }
    ]
  }
}

describe('the DOM wall', () => {
  it("finds the outermost host of what an extension drew, closed shadow roots and frames' documents included", () => {
    const found = findExtensionUi(loginPage(), new Set([VAULT]), WALL_ATTRIBUTE, 'main')
    expect([...found.hosts].sort((a, b) => a - b)).toEqual([4, 7, 14])
    expect([...found.documents]).toEqual([
      ['main', 100],
      ['pay', 130]
    ])
    expect([...findExtensionUi(loginPage(), null, WALL_ATTRIBUTE, 'main').hosts].sort((a, b) => a - b)).toEqual([4, 7, 8, 14])
    expect([...findExtensionUi(loginPage(new Map([[4, WALL_ATTRIBUTE]])), new Set([VAULT]), WALL_ATTRIBUTE, 'main').marked]).toEqual([4])
  })

  it("hides the wall's marks and the walled extensions' frames by address; a screenshot's only its marks, in place", () => {
    const wall = sheetRules({ attribute: WALL_ATTRIBUTE, ids: new Set([VAULT]), how: 'none' })
    expect(wall).toContain(`[${WALL_ATTRIBUTE}]`)
    expect(wall).toContain(`iframe[src^="${at(VAULT, '')}"]`)
    expect(wall).toContain('display: none !important')
    expect(sheetRules({ attribute: SHOT_ATTRIBUTE, ids: null, how: 'invisible' })).toBe(`[${SHOT_ATTRIBUTE}] { visibility: hidden !important }`)
  })

  /**
   * A tab whose debugger answers from a DOM that follows the attributes set and removed. `documents(n)` says how its
   * n-th `DOM.getDocument` goes: answered, failed, or never answered.
   */
  function fakePage(extensions = 1, documents: (n: number) => 'ok' | 'fail' | 'hang' = () => 'ok') {
    const log: string[] = []
    const marked = new Map<number, string>()
    let asked = 0
    let attached = false
    const page: ShotPage = {
      isDestroyed: () => false,
      session: { extensions: { getAllExtensions: () => Array.from({ length: extensions }) } },
      debugger: {
        isAttached: () => attached,
        attach: () => void (attached = true),
        detach: () => void (attached = false),
        sendCommand: (async (method: string, params: Record<string, unknown> = {}, sessionId?: string) => {
          log.push(`${method}${sessionId ? ` @${sessionId}` : ''}${params.nodeId ? ` ${params.nodeId} ${params.name}` : ''}`)
          if (method === 'Target.getTargetInfo') return { targetInfo: { targetId: 'main' } }
          if (method === 'Target.attachToTarget') return { sessionId: 'walls' }
          if (method === 'DOM.getDocument') {
            const how = documents(++asked)
            if (how === 'fail') throw new Error('No node')
            if (how === 'hang') return new Promise(() => {})
            return { root: loginPage(marked) }
          }
          if (method === 'DOM.setAttributeValue') marked.set(params.nodeId as number, params.name as string)
          if (method === 'DOM.removeAttribute') marked.delete(params.nodeId as number)
          if (method === 'Page.createIsolatedWorld') return { executionContextId: 5 }
          return {}
        }) as never,
        on: (() => {}) as never,
        removeListener: (() => {}) as never
      }
    }
    return { page, log, marked }
  }

  it('marks on a session of its own, once, and takes its marks off when closed', async () => {
    const { page, log, marked } = fakePage()
    const marker = new ExtensionUiMarker(page, { attribute: WALL_ATTRIBUTE, ids: new Set([VAULT]), how: 'none' })
    await marker.scan()
    expect([...marked.keys()].sort((a, b) => a - b)).toEqual([4, 7, 14])
    expect(log.filter((l) => l.startsWith('DOM.') || l.startsWith('Page.') || l.startsWith('Runtime.')).every((l) => l.includes('@walls'))).toBe(true)
    expect(log.filter((l) => l.startsWith('Page.createIsolatedWorld'))).toHaveLength(2)
    const before = log.length
    await marker.scan()
    expect(log.slice(before).filter((l) => l.startsWith('DOM.setAttributeValue'))).toEqual([])
    // Dark becomes walled too, Fake Vault not: its marks come off.
    await marker.setIds(new Set([DARK]))
    await marker.scan()
    expect([...marked.keys()]).toEqual([8])
    await marker.close()
    expect([...marked.keys()]).toEqual([])
    expect(log.at(-1)).toBe('Target.detachFromTarget')
  })

  it("leaves a screenshot alone on an identity without extensions, else hides every extension's drawing for it", async () => {
    const none = fakePage(0)
    expect(await withoutExtensionUi(none.page, async () => 'png')).toBe('png')
    expect(none.log).toEqual([])
    const { page, log, marked } = fakePage()
    let during: number[] = []
    expect(await withoutExtensionUi(page, async () => ((during = [...marked.keys()].sort((a, b) => a - b)), 'png'))).toBe('png')
    expect(during).toEqual([4, 7, 8, 14])
    await new Promise((r) => setTimeout(r, 10))
    expect(marked.size).toBe(0)
    expect(log.filter((l) => l.startsWith('DOM.setAttributeValue')).every((l) => l.endsWith(SHOT_ATTRIBUTE))).toBe(true)
  })

  it('takes no screenshot when the marks could not be put in: tries again once, then refuses (fail closed)', async () => {
    const once = fakePage(1, (n) => (n === 1 ? 'fail' : 'ok'))
    let during: number[] = []
    expect(await withoutExtensionUi(once.page, async () => ((during = [...once.marked.keys()]), 'png'), 50)).toBe('png')
    expect(during.length).toBeGreaterThan(0)
    for (const how of ['fail', 'hang'] as const) {
      const never = fakePage(1, () => how)
      let taken = false
      await expect(withoutExtensionUi(never.page, async () => ((taken = true), 'png'), 50)).rejects.toThrow(SHOT_REFUSAL)
      expect(taken).toBe(false)
      // Two passes (the marks' own clearing may follow).
      expect(never.log.filter((l) => l.startsWith('DOM.getDocument')).length).toBeGreaterThanOrEqual(2)
    }
  })

  it("makes a snapshot of a tab wait for its DOM wall's marks, and refuses it when they fail", async () => {
    // No wall up in the tab (nothing walled, or agents may use every extension): read as it is.
    const free = fakePage()
    expect(await withFreshWalls(free.page, async () => 'tree')).toBe('tree')
    expect(free.log).toEqual([])
    // A wall up: what the walled extension drew since its last scan is marked before the read.
    const walled = fakePage()
    const marker = new ExtensionUiMarker(walled.page, { attribute: WALL_ATTRIBUTE, ids: new Set([VAULT]), how: 'none' })
    marker.watch()
    let seen: number[] = []
    expect(await withFreshWalls(walled.page, async () => ((seen = [...walled.marked.keys()].sort((a, b) => a - b)), 'tree'))).toBe('tree')
    expect(seen).toEqual([4, 7, 14])
    await marker.close()
    expect(await withFreshWalls(walled.page, async () => 'tree')).toBe('tree')
    // Its passes failing: no read.
    const broken = fakePage(1, () => 'fail')
    const failing = new ExtensionUiMarker(broken.page, { attribute: WALL_ATTRIBUTE, ids: new Set([VAULT]), how: 'none' })
    failing.watch()
    let read = false
    await expect(withFreshWalls(broken.page, async () => ((read = true), 'tree'), 50)).rejects.toThrow(SNAPSHOT_REFUSAL)
    expect(read).toBe(false)
    await failing.close()
  })

  it('reads again at once after a whole pass with no change of the page since, without another pass', async () => {
    const { page, log } = fakePage()
    const marker = new ExtensionUiMarker(page, { attribute: WALL_ATTRIBUTE, ids: new Set([VAULT]), how: 'none' })
    // Marks in place already (an earlier pass): the next pass changes nothing, so it is fresh.
    await marker.fresh(SNAPSHOT_REFUSAL)
    await marker.fresh(SNAPSHOT_REFUSAL)
    const passes = log.filter((l) => l.startsWith('DOM.getDocument')).length
    await marker.fresh(SNAPSHOT_REFUSAL)
    expect(log.filter((l) => l.startsWith('DOM.getDocument'))).toHaveLength(passes)
    await marker.close()
  })
})
