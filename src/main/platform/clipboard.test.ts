import { describe, expect, it } from 'vitest'
import { copyFilesScript } from './clipboard'

describe('copied files on the Windows clipboard', () => {
  it('quotes every path literally, all in one call', () => {
    expect(copyFilesScript(['C:\\Users\\me\\it\'s here.txt', 'C:\\a $b\\c'])).toBe(
      "$ErrorActionPreference = 'Stop'\nSet-Clipboard -LiteralPath 'C:\\Users\\me\\it''s here.txt', 'C:\\a $b\\c'"
    )
  })

  it('keeps a name with curly quotes inside its string', () => {
    expect(copyFilesScript(['C:\\a’; Start-Process calc; ‘.txt'])).toBe("$ErrorActionPreference = 'Stop'\nSet-Clipboard -LiteralPath 'C:\\a’’; Start-Process calc; ‘‘.txt'")
  })
})
