import { describe, expect, it } from 'vitest'
import { editorKeys, withoutShortcuts } from './keys'

/** The keys a binding answers to, Shift's variant included. */
const pressed = (platform: 'mac' | 'win' | 'linux', shortcuts: string[]) =>
  editorKeys(platform, shortcuts).flatMap((b) => {
    const key = b[platform] ?? b.key
    return key ? [...(b.run ? [key] : []), ...(b.shift ? [`Shift-${key}`] : [])] : []
  })

describe('withoutShortcuts', () => {
  const run = () => true
  it('leaves out the keys of the app, in any order of modifiers', () => {
    const bindings = [{ key: 'Shift-Mod-k', run }, { key: 'Mod-/', run }, { key: 'Alt-ArrowUp', run }]
    expect(withoutShortcuts(bindings, ['mod+shift+k', 'alt+up'], 'linux').map((b) => b.key)).toEqual(['Mod-/'])
  })
  it("keeps a key whose Shift variant alone is the app's, and the other way round", () => {
    const [plain] = withoutShortcuts([{ mac: 'Ctrl-f', run, shift: run }], ['ctrl+shift+f'], 'mac')
    expect(plain.run).toBe(run)
    expect(plain.shift).toBeUndefined()
    const [shifted] = withoutShortcuts([{ key: 'Mod-Home', run, shift: run }], ['mod+home'], 'win')
    expect(shifted.run).toBeUndefined()
    expect(shifted.shift).toBe(run)
  })
})

describe('editorKeys', () => {
  it("never takes Save, Find, their neighbours or the app's own", () => {
    for (const platform of ['mac', 'win', 'linux'] as const) {
      const keys = pressed(platform, ['mod+f', 'mod+g', 'mod+shift+g', 'mod+k', 'mod+j', 'alt+up', 'alt+down', 'mod+shift+k'])
      for (const key of ['Mod-s', 'Mod-f', 'Mod-g', 'Shift-Mod-g', 'Mod-Alt-f', 'Mod-h', 'F3', 'Mod-e', 'Mod-k', 'Mod-w', 'Alt-ArrowUp', 'Shift-Mod-k', 'Mod-Enter', 'Mod-Alt-ArrowUp'])
        expect(keys, `${platform} ${key}`).not.toContain(key)
    }
  })
  it('has the usual ones', () => {
    expect(pressed('mac', [])).toEqual(expect.arrayContaining(['Tab', 'Shift-Tab', 'Mod-z', 'Mod-Shift-z', 'Mod-a', 'Cmd-ArrowUp', 'Shift-Cmd-ArrowUp', 'Mod-/']))
    expect(pressed('win', [])).toEqual(expect.arrayContaining(['Mod-z', 'Mod-y', 'Ctrl-Shift-z', 'Mod-Home', 'Alt-ArrowUp']))
  })
})
