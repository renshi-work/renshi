import { db } from '@renshi/server'
import { forgetAccountItems } from './agent-sets'
import { signatureFields, signaturesOf } from './signature'
import { accountPrefs, defaultAccount, prefs } from './compose'
import { accountIds, dropImap, incomingServer, mailAccounts, myAddress, outgoingServer, problemOf } from './imap'
import { folderOf, placeAccounts, placeFolders, pref, setPref } from './store'
import { forgetAccount, syncFolder, syncFolders } from './sync'
import { forgetSignaturePictures } from './signature-store'
import { FIRST_ACCOUNT, MAILBOX_COLORS, type Account, type AccountId, type AccountView, type Place, type Problem } from './types'

/**
 * The installation's mailboxes (Renshi's accounts, `accounts()`): each synced on its own, a problem each, the colour of
 * its initial, the default one; and what goes when one is removed.
 */

const problems = new Map<AccountId, Problem>()
/** The first sync of a mailbox, while it runs: how far, 0–1. */
const progress = new Map<AccountId, number>()


/** One mailbox's news for a place: its folders, then the Inbox, the place's folder and Sent (a conversation shows the user's replies). */
async function syncAccount(account: AccountId, place?: Place): Promise<Problem | null> {
  const first = !folderOf(account, 'inbox')?.syncedAt
  if (first) progress.set(account, 0)
  try {
    await syncFolders(account)
    if (first) progress.set(account, 0.1)
    const paths = new Set<string>()
    const inbox = folderOf(account, 'inbox')
    if (inbox) paths.add(inbox.path)
    const own = place ? placeFolders({ ...place, account }) : []
    for (const f of own) paths.add(f.path)
    if (place && 'box' in place && place.box === 'starred' && !own.length) {
      for (const role of ['sent', 'archive'] as const) {
        const f = folderOf(account, role)
        if (f) paths.add(f.path)
      }
    }
    const sent = folderOf(account, 'sent')
    if (sent) paths.add(sent.path)
    let done = 0
    for (const path of paths) {
      await syncFolder(account, path)
      if (first) progress.set(account, 0.1 + (0.9 * ++done) / paths.size)
    }
    problems.delete(account)
    return null
  } catch (err) {
    const problem = { ...problemOf(err), account }
    problems.set(account, problem)
    if (problem.kind === 'password') dropImap(account)
    return problem
  } finally {
    progress.delete(account)
  }
}

/**
 * The servers' news for a place: each mailbox it covers, all at once, one failing alone. Answers the first problem,
 * the local copy staying on screen.
 */
export async function syncPlace(place?: Place): Promise<Problem | null> {
  const ids = place ? placeAccounts(place) : accountIds()
  const results = await Promise.allSettled(ids.map((id) => syncAccount(id, place)))
  for (const r of results) if (r.status === 'fulfilled' && r.value) return r.value
  return null
}

/** The first problem of the mailboxes a place covers (each mailbox's own: `accountsView`). */
export function placeProblem(place?: Place): Problem | null {
  for (const id of place ? placeAccounts(place) : accountIds()) {
    const p = problems.get(id)
    if (p) return p
  }
  return null
}

/** Each mailbox's colour, 0–7, given once and kept while it exists. */
function colors(): Record<AccountId, number> {
  const kept = pref<Record<AccountId, number>>('colors', {})
  const ids = accountIds()
  let changed = false
  for (const id of Object.keys(kept)) {
    if (!ids.includes(id)) {
      delete kept[id]
      changed = true
    }
  }
  for (const id of ids) {
    if (kept[id] !== undefined) continue
    const taken = new Set(Object.values(kept))
    kept[id] = [0, 1, 2, 3, 4, 5, 6, 7].find((c) => !taken.has(c)) ?? Object.keys(kept).length % 8
    changed = true
  }
  if (changed) setPref('colors', kept)
  return kept
}

/** A mailbox's colour, chosen in its page (two mailboxes may share one). */
export function setMailboxColor(account: AccountId, color: number) {
  if (!accountIds().includes(account)) throw new Error('This mailbox is not in Mail.')
  if (!Number.isInteger(color) || color < 0 || color >= MAILBOX_COLORS) throw new Error(`A mailbox's colour is 0 to ${MAILBOX_COLORS - 1}.`)
  setPref('colors', { ...colors(), [account]: color })
}

/** Every mailbox as the pages show it, the first first. */
export function accountsView(): AccountView[] {
  const all = prefs()
  const chosen = defaultAccount()
  const color = colors()
  return mailAccounts().map((a) => {
    const { name, mailboxName } = accountPrefs(a.id, all)
    const problem = problems.get(a.id)
    return {
      id: a.id,
      address: a.label || a.values.MAIL_ADDRESS || '',
      ...(mailboxName.trim() && { mailboxName: mailboxName.trim() }),
      name,
      ...signatureFields(signaturesOf(all, a.id)),
      state: a.state,
      ...(a.line && { line: a.line }),
      ...(a.values.IMAP_SERVER && { imap: a.values.IMAP_SERVER }),
      ...(a.values.SMTP_SERVER && { smtp: a.values.SMTP_SERVER }),
      default: a.id === chosen,
      color: color[a.id] ?? 0,
      ...(problem && { problem }),
      ...(progress.has(a.id) && { progress: progress.get(a.id) })
    }
  })
}

export function setDefaultAccount(account: AccountId) {
  if (!accountIds().includes(account)) throw new Error('This mailbox is not in Mail.')
  setPref('prefs', { ...prefs(), defaultAccount: account })
}

/** The settings page's Servers for one mailbox: as Renshi names the servers it signed in to (no key read here). */
export async function accountServers(account: AccountId): Promise<Account> {
  const [address, incoming, outgoing] = await Promise.all([myAddress(account), incomingServer(account), outgoingServer(account)])
  return { address, imap: incoming, smtp: outgoing }
}

/** Renshi removed a mailbox: its connection, copy, drafts, links, prefs and signatures' pictures go. */
export function forgetMailbox(account: AccountId) {
  dropImap(account, true)
  problems.delete(account)
  progress.delete(account)
  forgetAccount(account)
  db.run('DELETE FROM draft_files WHERE draft IN (SELECT id FROM drafts WHERE account = ?)', [account])
  db.run('DELETE FROM drafts WHERE account = ?', [account])
  db.run('DELETE FROM thread_sessions WHERE account = ?', [account])
  forgetSignaturePictures(account)
  forgetAccountItems(account)
  const all = prefs()
  const { [account]: _gone, ...others } = all.accounts ?? {}
  // The first mailbox's prefs are the top-level fields (`accountPrefs`): a mailbox added in its place would take them
  // over, its signatures too.
  const first = account === FIRST_ACCOUNT ? { name: '', mailboxName: undefined, signatures: undefined, defaultSignature: undefined } : {}
  setPref('prefs', { ...all, ...first, accounts: others, ...(all.defaultAccount === account && { defaultAccount: undefined }) })
  const kept = pref<Record<AccountId, number>>('colors', {})
  delete kept[account]
  setPref('colors', kept)
}
