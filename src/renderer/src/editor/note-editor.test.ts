import { describe, expect, it } from 'vitest'
import { filterNoteBlocks } from './note-editor'

describe('the "/" blocks', () => {
  it.each(['ta', 'grid', 'rows', 'columns'])('"%s" finds Table', (query) => {
    expect(filterNoteBlocks(query).map((b) => b.id)).toContain('table')
  })
})
