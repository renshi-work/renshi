import { describe, expect, it } from 'vitest'
import type { PermissionRequest } from '../../../../shared/core/transcript'
import { isPermission, permissionKey, userKey, type KeyPress } from './ask-keys'

const press = (key: string, extra: Partial<KeyPress> = {}): KeyPress => ({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...extra })
const always = { canAlwaysAllow: true }
const once = { canAlwaysAllow: false }

describe('permissionKey', () => {
  it('Esc denies', () => {
    expect(permissionKey(press('Escape'), always)).toBe('deny')
    expect(permissionKey(press('Escape'), once)).toBe('deny')
  })

  it('Enter allows once', () => {
    expect(permissionKey(press('Enter'), always)).toBe('allow')
    expect(permissionKey(press('Enter'), once)).toBe('allow')
  })

  it('mod+Enter allows for this chat, Cmd on macOS and Ctrl elsewhere, only when offered', () => {
    expect(permissionKey(press('Enter', { metaKey: true }), always)).toBe('always')
    expect(permissionKey(press('Enter', { ctrlKey: true }), always)).toBe('always')
    expect(permissionKey(press('Enter', { ctrlKey: true }), once)).toBeNull()
    expect(permissionKey(press('Enter', { metaKey: true }), {})).toBeNull()
  })

  it('Shift or Alt with Enter or Esc, mod+Esc and other keys answer nothing', () => {
    expect(permissionKey(press('Enter', { shiftKey: true }), always)).toBeNull()
    expect(permissionKey(press('Enter', { altKey: true }), always)).toBeNull()
    expect(permissionKey(press('Escape', { shiftKey: true }), always)).toBeNull()
    expect(permissionKey(press('Escape', { ctrlKey: true }), always)).toBeNull()
    expect(permissionKey(press('a'), always)).toBeNull()
    expect(permissionKey(press(' '), always)).toBeNull()
    expect(permissionKey(press('Tab'), always)).toBeNull()
  })

  it('answers nothing while an input method composes', () => {
    expect(permissionKey(press('Enter', { isComposing: true }), always)).toBeNull()
    expect(permissionKey(press('Escape', { isComposing: true }), always)).toBeNull()
  })
})

describe('isPermission', () => {
  const base = { id: 'p1', toolName: 'Bash', input: {} } as unknown as PermissionRequest
  it('is a request that is neither questions nor keys', () => {
    expect(isPermission(base)).toBe(true)
    expect(isPermission({ ...base, questions: [] } as unknown as PermissionRequest)).toBe(false)
    expect(isPermission({ ...base, appKey: {} } as unknown as PermissionRequest)).toBe(false)
    expect(isPermission(undefined)).toBe(false)
  })
})

describe('userKey', () => {
  const inFrame = { closest: (selector: string) => (selector === '[data-app-frame]' ? {} : null) }
  const inChat = { closest: () => null }

  it('takes the user\'s own keys on Renshi', () => {
    expect(userKey({ isTrusted: true, target: inChat as never })).toBe(true)
    expect(userKey({ isTrusted: true, target: null })).toBe(true)
  })

  it('refuses a key a script made: a page in the chat cannot press Enter for the user', () => {
    expect(userKey({ isTrusted: false, target: inChat as never })).toBe(false)
    expect(userKey({ isTrusted: false, target: null })).toBe(false)
  })

  it('refuses a key from inside an app\'s frame', () => {
    expect(userKey({ isTrusted: true, target: inFrame as never })).toBe(false)
  })
})
