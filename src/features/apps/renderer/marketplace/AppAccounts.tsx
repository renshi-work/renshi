import { Fragment } from 'react'
import { PlusIcon } from 'lucide-react'
import { accountKeyDefs, accountsOf, type AppAccount, type AppInstallation, type AppManifest } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { Card } from '@renshi/design/components/card'
import { Empty, EmptyDescription, EmptyHeader } from '@renshi/design/components/empty'
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemSeparator, ItemTitle } from '@renshi/design/components/item'
import { cn } from '@/lib/utils'
import { report } from '@/lib/report'
import { appKeyState, keyConnectedLine, keyRefusedLine } from '../apps'
import { accountNoun, openAccountDialog } from '../install/AccountDialog'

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

/**
 * An installation's accounts (manifest `accounts`, SDK 1.6: Mail's mailboxes) on its page in Settings: each with its
 * label and state, Change and Remove; "Add ‹noun›" above. The dialogs are `install/AccountDialog.tsx`'s.
 */
export function AppAccounts({ installation, manifest }: { installation: AppInstallation; manifest: AppManifest }) {
  const accounts = accountsOf(installation)
  const label = manifest.accounts?.label
  const noun = accountNoun(manifest)
  const open = (request: { account?: string; remove?: boolean }) =>
    report(openAccountDialog({ installationId: installation.id, ...request }), `Could not open the ${noun}`)

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-sm font-medium">{accountsHeading(manifest)}</h2>
        <Button variant="outline" size="sm" onClick={() => open({})}>
          <PlusIcon data-icon="inline-start" />
          Add {noun}
        </Button>
      </div>
      <Card padding="none">
        {accounts.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyDescription>No {noun} yet</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          accounts.map((account, i) => {
            const name = (label && account.keyValues?.[label]) || `${noun[0].toUpperCase()}${noun.slice(1)} ${i + 1}`
            const { line, bad } = accountState(manifest, account)
            return (
              <Fragment key={account.id}>
                {i > 0 && <ItemSeparator className="my-0" />}
                <Item size="sm" variant="row">
                  <ItemMedia>
                    <span aria-hidden className="flex size-7 items-center justify-center rounded-md bg-muted text-xs font-semibold text-muted-foreground">
                      {name[0]?.toUpperCase()}
                    </span>
                  </ItemMedia>
                  <ItemContent className="min-w-0">
                    <ItemTitle>
                      <span className="truncate">{name}</span>
                    </ItemTitle>
                    <ItemDescription className="flex items-center gap-1.5">
                      <span aria-hidden className={cn('size-2 shrink-0 rounded-full', bad ? 'bg-warning' : 'bg-success')} />
                      <span className="truncate">{line}</span>
                    </ItemDescription>
                  </ItemContent>
                  <ItemActions>
                    <Button variant="outline" size="xs" onClick={() => open({ account: account.id })}>
                      Change
                    </Button>
                    <Button variant="ghost" size="xs" onClick={() => open({ account: account.id, remove: true })}>
                      Remove
                    </Button>
                  </ItemActions>
                </Item>
              </Fragment>
            )
          })
        )}
      </Card>
    </section>
  )
}
