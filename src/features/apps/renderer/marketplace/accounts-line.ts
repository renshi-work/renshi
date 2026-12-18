// An app with accounts (manifest `accounts`, SDK 1.6: Mail's mailboxes) in its page's header. The app lists, adds and
// changes them on its own settings page (Mail's `/settings`), with Renshi's dialogs (`../install/AccountDialog.tsx`).
import { accountKeyDefs, type AppAccount, type AppManifest } from '../../shared'
import { appKeyState, keyConnectedLine, keyRefusedLine } from '../apps'
import { accountNoun } from '../install/AccountDialog'

/** "Mailboxes": the manifest's `accounts.plural`, else "Accounts". */
export const accountsHeading = (manifest: Pick<AppManifest, 'accounts'>) => manifest.accounts?.plural ?? 'Accounts'

/** "3 mailboxes", "1 mailbox", "No mailbox yet": an installation's accounts in its header line. */
export function accountsLine(manifest: Pick<AppManifest, 'accounts'>, count: number): string {
  const noun = accountNoun(manifest)
  if (!count) return `No ${noun} yet`
  return count === 1 ? `1 ${noun}` : `${count} ${accountsHeading(manifest).toLowerCase()}`
}

/** One account's state, as its row says it: the check's own words for a refusal, what is missing, who it is connected as. */
export function accountState(manifest: AppManifest, account: AppAccount): { line: string; bad: boolean } {
  const defs = accountKeyDefs(manifest)
  const { refused, refusedLine, missing, connected } = appKeyState(defs, account)
  if (refused) return { line: refusedLine ?? keyRefusedLine(refused, true, defs), bad: true }
  if (missing) return { line: `No ${(missing.label ?? missing.name).toLowerCase()} yet`, bad: true }
  return { line: connected ? keyConnectedLine(connected) : 'Not checked yet', bad: false }
}
