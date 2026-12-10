import { describe, expect, it } from 'vitest'
import { errorMessage, ipcErrorMessage } from './errors'

describe('errorMessage', () => {
  it("gives an Error's message", () => {
    expect(errorMessage(new TypeError('bad input'))).toBe('bad input')
  })

  it('reads the message of an object that is not an Error', () => {
    expect(errorMessage({ message: 'refused' })).toBe('refused')
    expect(errorMessage({ message: 42 })).toBe('[object Object]')
  })

  it('gives a thrown string or nothing as text, never undefined', () => {
    expect(errorMessage('plain words')).toBe('plain words')
    expect(errorMessage(null)).toBe('null')
    expect(errorMessage(undefined)).toBe('undefined')
  })

  it("drops the prefix Electron's IPC puts in front of a main handler's message", () => {
    expect(errorMessage(new Error("Error invoking remote method 'x:y': Error: That session no longer exists."))).toBe(
      'That session no longer exists.'
    )
  })
})

describe('ipcErrorMessage', () => {
  it("strips Electron's prefix, and only that", () => {
    expect(ipcErrorMessage("Error invoking remote method 'downloads:open': Error: No application knows how to open this file.")).toBe(
      'No application knows how to open this file.'
    )
    expect(ipcErrorMessage("Error invoking remote method 'x:y': TypeError: bad")).toBe('bad')
    expect(ipcErrorMessage('That session no longer exists.')).toBe('That session no longer exists.')
  })
})
