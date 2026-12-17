import { describe, expect, it } from 'vitest'
import { mentionsAttachment, parsePeople, problemsOf, sizeText, withPeople } from '../../../../../resources/apps/vqa/mail/compose/people'

/** Mail's writing (resources/apps/vqa/mail/compose): the people a recipients row takes, what Send refuses. */
describe('Mail writing', () => {
  it('reads the people a paste holds', () => {
    expect(parsePeople('Nadia Haddad <nadia@quay-logistics.example>, tomas@harbourline.example; "Raman, Priya" <priya@harbourline.example>')).toEqual([
      { name: 'Nadia Haddad', address: 'nadia@quay-logistics.example' },
      { address: 'tomas@harbourline.example' },
      { name: 'Raman, Priya', address: 'priya@harbourline.example' }
    ])
    expect(parsePeople('a@one.example b@two.example\nmailto:c@three.example')).toEqual([{ address: 'a@one.example' }, { address: 'b@two.example' }, { address: 'c@three.example' }])
    expect(parsePeople(' , ;')).toEqual([])
  })

  it('keeps each address once', () => {
    expect(withPeople([{ address: 'Nadia@Quay-Logistics.example' }], [{ address: 'nadia@quay-logistics.example' }, { address: 'jo@harbourline.example' }])).toEqual([
      { address: 'Nadia@Quay-Logistics.example' },
      { address: 'jo@harbourline.example' }
    ])
  })

  it('says what keeps a draft from going, under its row', () => {
    expect(problemsOf({ to: [], cc: [], bcc: [] })).toEqual({ to: 'Add a recipient' })
    expect(problemsOf({ to: [{ address: 'nadia@quay-logistics.example' }, { address: 'priya@harbourline' }], cc: [], bcc: [] })).toEqual({ to: '“priya@harbourline” is not an email address' })
    expect(problemsOf({ to: [], cc: [], bcc: [{ address: 'jo@harbourline.example' }] })).toBeUndefined()
  })

  it('notices an attachment the text mentions', () => {
    expect(mentionsAttachment('<p>The report is <strong>attached</strong>.</p>')).toBe(true)
    expect(mentionsAttachment('<p>See you on Thursday.</p><p class="signature">Sam</p>')).toBe(false)
  })

  it('writes sizes as the attachments show them', () => {
    expect(sizeText(1.2 * 1024 * 1024)).toBe('1.2 MB')
    expect(sizeText(64 * 1024 * 1024)).toBe('64 MB')
    expect(sizeText(2048)).toBe('2 KB')
  })
})
