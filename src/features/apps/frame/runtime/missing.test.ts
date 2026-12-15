import { createMemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { isMissingItem, MissingItem } from './missing'

describe('isMissingItem', () => {
  it("is a 404 Response the app throws, not another status nor an error of the app's", () => {
    expect(isMissingItem(new Response(null, { status: 404 }))).toBe(true)
    expect(isMissingItem(new Response(null, { status: 500 }))).toBe(false)
    expect(isMissingItem(new Error('404'))).toBe(false)
    expect(isMissingItem({ status: 404 })).toBe(false)
    expect(isMissingItem(undefined)).toBe(false)
  })

  it("is a loader's 404 too, as React Router hands it over", async () => {
    const loader = () => {
      throw new Response(null, { status: 404 })
    }
    const router = createMemoryRouter([{ id: 'item', path: '/issues/:key', loader }], { initialEntries: ['/issues/ENG-1'] })
    await vi.waitFor(() => expect(router.state.errors).not.toBeNull())
    expect(isMissingItem(router.state.errors?.item)).toBe(true)
    router.dispose()
  })
})

describe('MissingItem', () => {
  const page = () => {
    const told: boolean[] = []
    const state = { hidden: false }
    return { told, state, missing: new MissingItem((missing) => told.push(missing), () => state.hidden) }
  }

  it('tells Renshi each change once', () => {
    const { told, missing } = page()
    missing.say()
    missing.set(true)
    missing.set(true)
    missing.set(false)
    expect(told).toEqual([true, false])
  })

  it('says nothing while an <Activity> hides the page, whose cleanups run with the error still there', () => {
    const { told, state, missing } = page()
    missing.set(true)
    state.hidden = true
    missing.set(false)
    state.hidden = false
    missing.set(true)
    missing.say()
    expect(told).toEqual([true])
  })

  it('says it is gone once shown again, when the app changed while hidden', () => {
    const { told, state, missing } = page()
    missing.set(true)
    state.hidden = true
    missing.set(false)
    state.hidden = false
    missing.say()
    expect(told).toEqual([true, false])
  })
})
