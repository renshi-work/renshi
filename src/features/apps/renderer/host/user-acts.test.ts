import { describe, expect, it } from 'vitest'
import { ACTIVATION_MS, UserActs, RenshiInput, type FrameFacts } from './user-acts'

/** A frame on screen with Renshi's focus in it, the window activated, at `now`. */
const facts = (now: number, more: Partial<FrameFacts> = {}): FrameFacts => ({ shown: true, focused: true, active: true, now, ...more })

/** One window: its Renshi input clock and a frame's acts. */
function frame() {
  const input = new RenshiInput()
  return { input, acts: new UserActs(input) }
}

const win = { width: 1400, height: 900 }
const dialog = { modal: true, popup: true, rects: [{ x: 0, y: 0, ...win }] }

describe("the user's act in an app's frame, as Renshi's window sees it", () => {
  it('is a press or key in the frame: it took the focus from the user and the window is activated', () => {
    const { acts } = frame()
    acts.focused(1000, false)
    expect(acts.acted(facts(1010))).toBe(true)
    // Not on screen (an <Activity> hides it), not where the focus is, or no activation (none for 5 s, or only Esc).
    expect(acts.acted(facts(1010, { shown: false }))).toBe(false)
    expect(acts.acted(facts(1010, { focused: false }))).toBe(false)
    expect(acts.acted(facts(1010, { active: false }))).toBe(false)
  })

  it('is not a press on Renshi: its activation lasts 5 s, also for a page that had the focus before', () => {
    const { input, acts } = frame()
    acts.focused(1000, false)
    // A press on one of Renshi's buttons that leaves the focus in the frame (its mousedown prevented).
    input.at(2000)
    expect(acts.acted(facts(2010))).toBe(false)
    expect(acts.acted(facts(2000 + ACTIVATION_MS - 1))).toBe(false)
    // Later, the activation can only be the frame's own: Renshi had no input to give it.
    expect(acts.acted(facts(2000 + ACTIVATION_MS))).toBe(true)
    // The user pressed Renshi, then the frame (its focus left and came back): theirs.
    input.at(9000)
    acts.focused(9100, false)
    expect(acts.acted(facts(9110))).toBe(true)
  })

  it("is not a focus the page asked for (focus()) after a press on Renshi's free space", () => {
    const { input, acts } = frame()
    input.at(1000)
    acts.focused(1100, true)
    expect(acts.acted(facts(1200))).toBe(false)
    // Past the press's activation, one is the user's in the frame.
    expect(acts.acted(facts(1000 + ACTIVATION_MS))).toBe(true)
  })
})

describe("keys a page sends to Renshi's window handlers", () => {
  it('go only from the frame on screen that the user put the focus in, Esc included', () => {
    const { acts } = frame()
    acts.focused(1000, false)
    expect(acts.typed(facts(60_000, { active: false }))).toBe(true)
    // Hidden (another place on screen, the Notifications list): its j/k/Backspace are not the user's.
    expect(acts.typed(facts(60_000, { shown: false }))).toBe(false)
    expect(acts.typed(facts(60_000, { focused: false }))).toBe(false)
  })

  it('not from a focus the page asked for, until the user acts in it', () => {
    const { input, acts } = frame()
    input.at(1000)
    acts.focused(1100, true)
    expect(acts.typed(facts(1200, { active: false }))).toBe(false)
    expect(acts.typed(facts(1200))).toBe(false)
    // A key of the user's in the page (its activation, Renshi idle for 5 s): from now on its keys go.
    expect(acts.typed(facts(1000 + ACTIVATION_MS))).toBe(true)
    expect(acts.typed(facts(70_000, { active: false }))).toBe(true)
  })
})

describe("a page's overlays over Renshi's window", () => {
  it('lift as the page says when its press (or a key of Renshi it heard) opened them, until they all close', () => {
    const { input, acts } = frame()
    acts.focused(1000, false)
    expect(acts.lift(dialog, win, facts(1010))).toEqual(dialog)
    // Open for a minute: still lifted.
    expect(acts.lift(dialog, win, facts(61_000, { active: false }))).toEqual(dialog)
    expect(acts.lift(null, win, facts(62_000))).toBe(null)
    // Linear's s/p/a… menus: the user's key on Renshi (the row focused there), relayed to the page.
    input.at(70_000)
    acts.keyed(70_001)
    expect(acts.lift(dialog, win, facts(70_050, { focused: false }))).toEqual(dialog)
  })

  it('without the user, never cover Renshi: no modal lift, only toast-sized overlays beyond the page box', () => {
    const { input, acts } = frame()
    // A page asking a whole-window lift on its own (no press for 5 s), or right after a press on Renshi.
    expect(acts.lift(dialog, win, facts(60_000, { active: false }))).toEqual({ modal: false, popup: true, rects: [] })
    input.at(70_000)
    expect(acts.lift(dialog, win, facts(70_010, { focused: false }))).toEqual({ modal: false, popup: true, rects: [] })
    // The same as "toasts" (not a popup) and as many small ones tiling the window.
    expect(acts.lift({ ...dialog, modal: false, popup: false }, win, facts(80_000, { active: false }))).toEqual({ modal: false, popup: false, rects: [] })
    const tiles = Array.from({ length: 50 }, (_, i) => ({ x: (i % 10) * 140, y: Math.floor(i / 10) * 180, width: 140, height: 180 }))
    expect(acts.lift({ modal: false, popup: false, rects: tiles }, win, facts(80_000, { active: false }))?.rects).toEqual([])
    // Its toasts and a tooltip on hover show as today.
    const toasts = { modal: false, popup: false, rects: [{ x: 1020, y: 760, width: 356, height: 60 }, { x: 1020, y: 820, width: 356, height: 60 }] }
    expect(acts.lift(toasts, win, facts(80_000, { active: false }))).toEqual(toasts)
    const tooltip = { modal: false, popup: true, rects: [{ x: 300, y: 200, width: 120, height: 28 }, ...toasts.rects] }
    expect(acts.lift(tooltip, win, facts(80_000, { active: false }))).toEqual(tooltip)
  })

  it("count the user's press when it comes after the page's own overlay opened (a tooltip, then a click)", () => {
    const { acts } = frame()
    const tooltip = { modal: false, popup: true, rects: [{ x: 300, y: 200, width: 120, height: 28 }] }
    expect(acts.lift(tooltip, win, facts(60_000, { active: false }))).toEqual(tooltip)
    acts.focused(60_500, false)
    expect(acts.lift(dialog, win, facts(60_510))).toEqual(dialog)
  })
})
