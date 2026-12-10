import { useEffect } from 'react'
import { RotateCwIcon } from 'lucide-react'
import type { SystemChecks } from '../shared'
import { AlertDialog, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@renshi/design/components/alert-dialog'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { ComputerChecks } from './ComputerChecks'
import { agentReady } from './checks'
import { refreshSystemChecks } from './use-system-checks'
import { trackUi } from '@/lib/telemetry'
import type { SettingsPageId } from '@/settings/page-ids'

/**
 * Blocks the main screen when git or a connected agent went missing after onboarding (agent
 * signed out, git override removed): the "Your computer" rows that fail. No way to dismiss it:
 * it goes once a check finds everything. Settings stay usable.
 */
export function SetupChecksDialog({
  open,
  checks,
  checking,
  onOpenSettings
}: {
  open: boolean
  checks: SystemChecks | null
  checking: boolean
  onOpenSettings: (page: SettingsPageId, target?: string) => void
}) {
  const shown = open && !!checks
  // Once each time it appears, with what was missing then.
  useEffect(() => {
    if (!shown || !checks) return
    const git = !checks.git.ok
    const agent = !agentReady(checks)
    trackUi({ event: 'setup_blocked', missing: git && agent ? 'git_and_agent' : git ? 'git' : 'agent' })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it appears, not on each re-check
  }, [shown])

  return (
    <AlertDialog open={shown}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-lg" aria-describedby={undefined} onEscapeKeyDown={(e) => e.preventDefault()}>
        <AlertDialogHeader>
          <AlertDialogTitle>Finish setting up Renshi</AlertDialogTitle>
        </AlertDialogHeader>
        {checks && <ComputerChecks gate checks={checks} onGitSettings={() => onOpenSettings('git', 'git-executable')} />}
        <AlertDialogFooter>
          <Button variant="ghost" size="sm" disabled={checking} onClick={() => void refreshSystemChecks()}>
            {checking ? <Spinner data-icon="inline-start" /> : <RotateCwIcon data-icon="inline-start" />}
            Check again
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
