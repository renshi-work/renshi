import { describe, expect, it } from 'vitest'
import { ANSWERED_MAX, CONTEXT_MAX, capText, ownText, withoutSignature, writeContext } from '../../../../../resources/apps/vqa/mail/compose/ask'
import { changeFrom, defaultSignatureOf, FROM_NOT_CHANGED, fromChoices, signatureChoices } from '../../../../../resources/apps/vqa/mail/compose/from'
import { mentionsAttachment, parsePeople, problemsOf, sizeText, withoutSignatureBlock, withPeople } from '../../../../../resources/apps/vqa/mail/compose/people'
import { signatureBlockHtml, splitSignatureBlock } from '../../../../../resources/apps/vqa/mail/signature'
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
          reply: '<p>Hi Rui,</p><p></p>'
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

    it('offers the signatures of the mailbox written from, its default marked', () => {
      const support = { ...box('b2', 'connected'), signatures: [{ id: 's1', name: 'Full' }, { id: 's2', name: 'Short' }], defaultSignature: 's2' }
      expect(signatureChoices(support)).toEqual([
        { id: 's1', name: 'Full' },
        { id: 's2', name: 'Short', default: true }
      ])
      expect(signatureChoices(box('1', 'connected'))).toEqual([])
      expect(signatureChoices(undefined)).toEqual([])
      // Changing From puts that mailbox's default, none when it has none.
      expect(defaultSignatureOf(support)).toBe('s2')
      expect(defaultSignatureOf(box('1', 'connected'))).toBeUndefined()
      expect(defaultSignatureOf({ signatures: [{ id: 's1', name: 'Full' }], defaultSignature: 'gone' })).toBeUndefined()
    })

    it('changes From only once the draft is saved with it, then puts its signature; a failed save keeps the old ones', async () => {
      const steps = (saved: boolean) => {
        const done: string[] = []
        return {
          done,
          setAccount: (account: string) => void done.push(`from ${account}`),
          save: async () => (done.push('save'), saved),
          setSignature: async () => void done.push('signature'),
          failed: (words: string) => void done.push(words)
        }
      }
      const ok = steps(true)
      expect(await changeFrom('1', 'b2', ok)).toBe(true)
      expect(ok.done).toEqual(['from b2', 'save', 'signature'])
      // Not saved: mailbox A's signature never goes in a message from B; From goes back, and the user is told.
      const failed = steps(false)
      expect(await changeFrom('1', 'b2', failed)).toBe(false)
      expect(failed.done).toEqual(['from b2', 'save', 'from 1', FROM_NOT_CHANGED])
      expect(FROM_NOT_CHANGED).toBe('Could not change the mailbox.')
    })
  })
})

/** `splitSignatureBlock` is the server's (task B of the signatures plan): these run once it is built. */
const splitBuilt = (() => {
  try {
    splitSignatureBlock('<p>Hi</p>')
    return true
  } catch {
    return false
  }
})()

describe('a draft’s signature block, left out of what is read', () => {
  const block = signatureBlockHtml('s1', 'Full', '<table><tr><td>Sam Rivera</td><td>The brochure is attached to every quote.</td></tr></table>')

  it('reads a draft without a block as it is', () => {
    expect(withoutSignatureBlock('<p>Hi Rui,</p><p class="signature">Sam</p>')).toBe('<p>Hi Rui,</p><p class="signature">Sam</p>')
    expect(mentionsAttachment('<p>See you on Thursday.</p>')).toBe(false)
  })

  it.runIf(splitBuilt)('leaves the signature out of the attachment check and the writing help', () => {
    const html = `<p>Hi Rui,</p><p>See you on Thursday.</p>${block}`
    expect(withoutSignatureBlock(html)).toBe('<p>Hi Rui,</p><p>See you on Thursday.</p>')
    // The signature says "attached": the words above it do not.
    expect(mentionsAttachment(html)).toBe(false)
    expect(mentionsAttachment(`<p>The report is attached.</p>${block}`)).toBe(true)
    const context = writeContext({ subject: 'Berth 4', reply: html })
    expect(context.find((p) => p.label === 'The reply so far')?.text).toBe('Hi Rui,\nSee you on Thursday.')
  })
})
