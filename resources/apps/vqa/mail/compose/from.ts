import type { RichTextSignatureChoice } from '@renshi/app-sdk'
import { mailboxLabel, type AccountId, type AccountView } from '../types'

/**
 * A new message's From (several mailboxes): the menu's choices, and the signatures that follow the mailbox picked. Pure,
 * so `mail-compose.test.ts` reads it.
 */

export interface FromChoice {
  id: AccountId
  /** Its name in Mail ("Work"), else its address (`mailboxLabel`); the address beside it when they differ. */
  label: string
  address: string
  /** Its name in Mail, for its initial. */
  mailboxName?: string
  /** Its initial's colour, 0–7. */
  color: number
  /** It cannot send: its password was refused. */
  disabled: boolean
  /** Why it is disabled, said beside it. */
  note?: string
}

/** The menu's mailboxes, as `accountsView` lists them; none when there is only one (no From row then). */
export function fromChoices(accounts: AccountView[]): FromChoice[] {
  if (accounts.length < 2) return []
  return accounts.map((a) => ({
    id: a.id,
    label: mailboxLabel(a),
    address: a.address,
    ...(a.mailboxName && { mailboxName: a.mailboxName }),
    color: a.color,
    disabled: a.state === 'refused',
    ...(a.state === 'refused' && { note: 'Password refused' })
  }))
}

/** The signatures a message from this mailbox offers (`RichTextSignatures.choices`), its default marked. */
export function signatureChoices(account: Pick<AccountView, 'signatures' | 'defaultSignature'> | undefined): RichTextSignatureChoice[] {
  return (account?.signatures ?? []).map(({ id, name }) => ({ id, name, ...(id === account?.defaultSignature && { default: true }) }))
}

/** The signature a message from this mailbox starts with: its default, else none. */
export function defaultSignatureOf(account: Pick<AccountView, 'signatures' | 'defaultSignature'> | undefined): string | undefined {
  const id = account?.defaultSignature
  return id && account.signatures.some((s) => s.id === id) ? id : undefined
}
