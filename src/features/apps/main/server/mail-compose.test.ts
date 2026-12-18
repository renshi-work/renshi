import { describe, expect, it } from 'vitest'
import { ANSWERED_MAX, CONTEXT_MAX, capText, ownText, signatureOf, withoutSignature, writeContext } from '../../../../../resources/apps/vqa/mail/compose/ask'
import { fromChoices, swapSignature } from '../../../../../resources/apps/vqa/mail/compose/from'
import { mentionsAttachment, parsePeople, problemsOf, sizeText, withPeople } from '../../../../../resources/apps/vqa/mail/compose/people'
import type { AccountView } from '../../../../../resources/apps/vqa/mail/types'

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

  describe('the writing help’s context', () => {
    it('gives a message’s own words: no quoted history, no signature', () => {
      expect(ownText({ text: 'Sam,\n\nCan we move Thursday?\n\n-- \nRui Tavares\nSales\n\nOn 14 Dec 2026, Sam <sam@harbourline.example> wrote:\n> Thursday at 10' })).toBe('Sam,\n\nCan we move Thursday?')
      expect(ownText({ text: 'Fine by me.\n\nSent from my iPhone' })).toBe('Fine by me.')
      expect(
        ownText({ html: '<div dir="ltr"><p>Friday works.</p><p>Rui</p></div><div class="gmail_quote"><div>On Mon, Sam wrote:</div><blockquote>Thursday?</blockquote></div>' })
      ).toBe('Friday works.\nRui')
      expect(ownText({ html: '<p>See below.</p><blockquote type="cite"><p>old</p></blockquote>' })).toBe('See below.')
    })

    it('leaves the user’s own signature out of the reply', () => {
      expect(withoutSignature('Hi Rui,\nFriday it is.\n\nSam Okafor\nBerth planning', 'Sam Okafor\nBerth planning')).toBe('Hi Rui,\nFriday it is.')
      expect(withoutSignature('Hi Rui', '')).toBe('Hi Rui')
    })

    it('says the subject, the message answered and the reply, capped', () => {
      const context = writeContext(
        {
          subject: 'Re: Can we move Thursday’s call?',
          answered: { from: { name: 'Rui Tavares', address: 'rui@acme-chandlery.example' }, at: 0, body: { text: 'Could we move our call?\n\n> quoted' } },
          reply: '<p>Hi Rui,</p><p></p><p class="signature">Sam</p>',
          signature: 'Sam'
        },
        () => '15 Dec 2026, 16:12'
      )
      expect(context).toEqual([
        { label: 'Subject', text: 'Re: Can we move Thursday’s call?' },
        { label: 'The email being answered, from Rui Tavares <rui@acme-chandlery.example>, 15 Dec 2026, 16:12', text: 'Could we move our call?' },
        { label: 'The reply so far', text: 'Hi Rui,' }
      ])
      const long = writeContext({ subject: 'x', answered: { body: { text: 'word '.repeat(10_000) } }, reply: `<p>${'more '.repeat(10_000)}</p>` })
      expect(long[1].label).toBe('The email being answered')
      expect(long[1].text.length).toBeLessThanOrEqual(ANSWERED_MAX)
      expect(long.reduce((n, p) => n + p.label.length + p.text.length, 0)).toBeLessThanOrEqual(CONTEXT_MAX)
      expect(writeContext({ subject: ' ' })).toEqual([])
    })

    it('cuts a long text at a word', () => {
      expect(capText('one two three four', 12)).toBe('one two …')
      expect(capText('short', 12)).toBe('short')
    })

    it('takes the signature of the mailbox written from', () => {
      const prefs = { signature: 'Sam', accounts: { b2: { name: 'Sam', signature: 'Support desk' } } }
      expect(signatureOf(prefs, '1')).toBe('Sam')
      expect(signatureOf(prefs, undefined)).toBe('Sam')
      expect(signatureOf(prefs, 'b2')).toBe('Support desk')
      expect(signatureOf(prefs, 'gone')).toBe('')
    })
  })

  describe('From, with several mailboxes', () => {
    const box = (id: string, state: AccountView['state'], mailboxName?: string): AccountView => ({
      id,
      address: `${id}@harbourline.example`,
      ...(mailboxName && { mailboxName }),
      name: 'Sam Okafor',
      signatures: [],
      state,
      default: false,
      color: 1
    })

    it('lists every mailbox, a refused one not choosable; none with one mailbox', () => {
      expect(fromChoices([box('1', 'connected')])).toEqual([])
      // Named by its name in Mail, else its address; never by the user's name, which every mailbox may share.
      const choices = fromChoices([box('1', 'connected', 'Work'), box('b2', 'refused')])
      expect(choices.map((c) => [c.label, c.address, c.mailboxName, c.disabled, c.note])).toEqual([
        ['Work', '1@harbourline.example', 'Work', false, undefined],
        ['b2@harbourline.example', 'b2@harbourline.example', undefined, true, 'Password refused']
      ])
    })

    it('changes the signature with the mailbox', () => {
      const html = '<p>Hi Rui,</p><p></p><p class="signature">Sam O&#39;Kafor<br>Berth planning</p>'
      expect(swapSignature(html, "Sam O'Kafor\nBerth planning", 'Support desk')).toBe('<p>Hi Rui,</p><p></p><p class="signature">Support desk</p>')
      // As the editor writes it back: no class, an apostrophe as is.
      expect(swapSignature("<p>Hi</p><p>Sam O'Kafor<br>Berth planning</p>", "Sam O'Kafor\nBerth planning", 'Desk\nHarbourline')).toBe('<p>Hi</p><p>Desk<br>Harbourline</p>')
      expect(swapSignature('<p>Hi</p>', '', 'Desk')).toBe('<p>Hi</p><p></p><p class="signature">Desk</p>')
      expect(swapSignature('<p>Hi</p><p></p><p class="signature">Sam</p>', 'Sam', '')).toBe('<p>Hi</p>')
      expect(swapSignature('<p>Hi</p>', 'Sam', '')).toBe('<p>Hi</p>')
    })
  })
})

