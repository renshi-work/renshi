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

/** Said when From could not change (the draft was not saved with the new mailbox). */
export const FROM_NOT_CHANGED = 'Could not change the mailbox.'

/** What changing From does to the writer: the draft's mailbox, its save, its signature, words for the user. */
export interface FromSteps {
  setAccount: (account: AccountId) => void
  /** Saves the draft now: false when it could not be. */
  save: () => Promise<boolean>
  /** Puts the new mailbox's default signature in the text. */
  setSignature: () => Promise<void>
  failed: (words: string) => void
}

/**
 * A new message's From changed from `before` to `account`: the draft saved with it first (the server reads the
 * signature of the draft's mailbox), then that mailbox's default put in. A save that fails changes nothing: From goes
 * back to `before`, the old signature stays (one mailbox's signature never goes in a message from another), and the
 * user is told. True when it changed.
 */
export async function changeFrom(before: AccountId, account: AccountId, steps: FromSteps): Promise<boolean> {
  steps.setAccount(account)
  if (!(await steps.save())) {
    steps.setAccount(before)
    steps.failed(FROM_NOT_CHANGED)
    return false
  }
  await steps.setSignature()
  return true
}
