import { join } from 'node:path'
import { expect, it } from 'vitest'
import { dataFileKind } from './data-file-kind'

it('says what an unreadable data file is, never a name that comes from the user', () => {
  const data = join('/data', 'sessions', '1f0c')
  expect(dataFileKind(join(data, 'unsaved', '0d1f6a9b2c3e4f5061728394.json'))).toBe('unsaved edits')
  expect(dataFileKind(join(data, 'unsaved-artifacts', '0d1f6a9b2c3e4f5061728394.json'))).toBe('unsaved edits')
  expect(dataFileKind(join(data, 'chats', '77aa.jsonl'))).toBe("a chat's conversation")
  expect(dataFileKind(join('/data', 'sessions', '1f0c.json'))).toBe('a session')
  expect(dataFileKind(join('/data', 'settings.json'))).toBe('settings')
  expect(dataFileKind(join('/data', 'routines.json'))).toBe('routines')
})
