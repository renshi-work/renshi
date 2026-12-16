import { describe, expect, it } from 'vitest'
import { droppedFolders } from './path-room'

describe('the folders of a path in a narrow header', () => {
  it('all show while there is room, or before anything is measured', () => {
    expect(droppedFolders([50, 40], 100, 190, 30)).toBe(0)
    expect(droppedFolders([50, 40], 100, 0, 30)).toBe(0)
    expect(droppedFolders([], 100, 20, 30)).toBe(0)
  })

  it('give way from the left, with room for the "…" in their place', () => {
    expect(droppedFolders([50, 40, 60], 100, 240, 30)).toBe(1)
    expect(droppedFolders([50, 40, 60], 100, 229, 30)).toBe(2)
  })

  it('all go before the name is cut', () => {
    expect(droppedFolders([50, 40], 300, 200, 30)).toBe(2)
  })
})
