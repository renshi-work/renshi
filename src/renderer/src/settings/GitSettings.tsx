import { useEffect, useRef, useState } from 'react'
import type { BranchPrefix } from '../../../shared/app-settings'
import { Button } from '@renshi/design/components/button'
import { Field, FieldLabel } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { RadioGroup, RadioGroupItem } from '@renshi/design/components/radio-group'
import { Switch } from '@renshi/design/components/switch'
import { CommitInput, PathInput } from '@/settings/PathInput'
import { SettingRow } from '@/settings/SettingRow'
import { SettingsPage } from '@/settings/SettingsPage'
import { CopyField } from '@/components/CopyField'
import { StatusDot } from '@/components/StatusDot'
import { applySettings, saveSettings, useSettings } from '@/hooks/use-settings'
import { refreshSystemChecks, useSystemChecks } from '../../../features/onboarding/renderer'
import { projectsClient, settingsClient, systemClient } from '@/lib/clients'
import { errorMessage } from '@/lib/errors'
import { ignore } from '@/lib/report'

export function GitSettings() {
  const settings = useSettings()
  const [login, setLogin] = useState<string | null | undefined>(undefined)
  const [defaults, setDefaults] = useState<{ workspaces: string; repos: string } | null>(null)

  useEffect(() => {
    void projectsClient.githubUser().then(setLogin).catch(ignore)
  }, [])
  // The default folders, shown while no folder is set.
  useEffect(() => {
    void settingsClient.paths().then(setDefaults).catch(ignore)
  }, [settings.workspacesDir, settings.reposDir])

  const prefix =
    settings.branchPrefix === 'github' ? (login ?? '') : settings.branchPrefix === 'custom' ? settings.customBranchPrefix.trim() : ''
  const example = `${prefix ? `${prefix}/` : ''}checkout-flow-regression`

  return (
    <SettingsPage title="Git" description="A session in a separate copy works in its own folder, on its own branch (a git worktree).">
      <GitExecutable />
      <SettingRow
        id="branch-prefix"
        stacked
        label="Branch name prefix"
        description={
          <>
            Example: <code className="font-mono text-xs">{example}</code>
          </>
        }
      >
        <RadioGroup value={settings.branchPrefix} onValueChange={(v) => saveSettings({ type: 'preference', key: 'branchPrefix', value: v as BranchPrefix })} className="gap-3">
          <Field orientation="horizontal">
            <RadioGroupItem value="github" id="prefix-github" />
            <FieldLabel htmlFor="prefix-github" className="font-normal">
              GitHub username
              <span className="text-muted-foreground">
                {login === undefined ? '' : login ? `(${login})` : '(sign in with "gh auth login"; no prefix until then)'}
              </span>
            </FieldLabel>
          </Field>
          <Field orientation="horizontal">
            <RadioGroupItem value="custom" id="prefix-custom" />
            <FieldLabel htmlFor="prefix-custom" className="font-normal">
              Custom
            </FieldLabel>
            {settings.branchPrefix === 'custom' && (
              <CommitInput
                className="w-48"
                value={settings.customBranchPrefix}
                placeholder="qa"
                onCommit={(value) => saveSettings({ type: 'preference', key: 'customBranchPrefix', value })}
              />
            )}
          </Field>
          <Field orientation="horizontal">
            <RadioGroupItem value="none" id="prefix-none" />
            <FieldLabel htmlFor="prefix-none" className="font-normal">
              None
            </FieldLabel>
          </Field>
        </RadioGroup>
      </SettingRow>
      <SettingRow
        id="rename-branches"
        label="Name branches after the session"
        description="A session started without a name gets a placeholder branch, renamed after its title when you send the first message."
      >
        <Switch checked={settings.renameBranches} onCheckedChange={(renameBranches) => saveSettings({ type: 'preference', key: 'renameBranches', value: renameBranches })} />
      </SettingRow>
      <SettingRow
        id="delete-branches"
        label="Delete the branch with the session"
        description="Deleting a session always removes its separate copy. With this on, its local branch is deleted too, including commits that were never pushed."
      >
        <Switch checked={settings.deleteBranches} onCheckedChange={(deleteBranches) => saveSettings({ type: 'preference', key: 'deleteBranches', value: deleteBranches })} />
      </SettingRow>
      <SettingRow id="workspaces-dir" stacked label="Separate copies folder" description="New separate copies go here, one folder per project.">
        <PathInput
          value={settings.workspacesDir}
          placeholder={defaults?.workspaces ?? ''}
          onCommit={(value) => applySettings({ type: 'preference', key: 'workspacesDir', value })}
        />
      </SettingRow>
      <SettingRow id="repos-dir" stacked label="Clone location" description="Where “Clone from GitHub” puts repositories, unless you pick another folder.">
        <PathInput value={settings.reposDir} placeholder={defaults?.repos ?? ''} onCommit={(value) => applySettings({ type: 'preference', key: 'reposDir', value })} />
      </SettingRow>
    </SettingsPage>
  )
}

/** Git's status (path and version, or how to install it) and the executable override, `Settings.executables.git`. */
function GitExecutable() {
  const settings = useSettings()
  const { checks } = useSystemChecks()
  const git = checks?.git
  const override = settings.executables.git ?? ''
  const [draft, setDraft] = useState(override)
  // Follow the saved value when it changes elsewhere (Browse…, Use detected, a reset).
  const [synced, setSynced] = useState(override)
  if (synced !== override) {
    setSynced(override)
    setDraft(override)
  }

  // Look again on opening (re-reading the PATH: git may have been installed since) and after each change of the path.
  const opened = useRef(false)
  useEffect(() => {
    void refreshSystemChecks(!opened.current)
    opened.current = true
  }, [override])

  const [error, setError] = useState('')
  const setExecutable = (path: string) => {
    setDraft(path)
    setError('')
    if (path !== override) applySettings({ type: 'executable', tool: 'git', path }).catch((err) => setError(errorMessage(err)))
  }

  return (
    <SettingRow
      id="git-executable"
      stacked
      label={
        <>
          <StatusDot status={!git ? 'off' : git.ok ? 'ok' : 'error'} />
          Git
        </>
      }
      description={
        !git ? undefined : git.ok ? (
          <>
            {git.version} · <span className="font-mono text-xs break-all">{git.path}</span>
          </>
        ) : git.missingOverride ? (
          `No executable at ${git.missingOverride}`
        ) : (
          'Not installed'
        )
      }
    >
      <div className="flex gap-2">
        <Input
          className="flex-1 font-mono text-xs"
          spellCheck={false}
          placeholder={(!override && git?.path) || 'Not found on PATH'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => setExecutable(draft.trim())}
          onKeyDown={(e) => e.key === 'Enter' && setExecutable(draft.trim())}
        />
        <Button
          variant="outline"
          onClick={async () => {
            const path = await systemClient.pickFile()
            if (path) setExecutable(path)
          }}
        >
          Browse…
        </Button>
        {override && (
          <Button variant="ghost" onClick={() => setExecutable('')}>
            Use detected
          </Button>
        )}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {git && !git.ok && <CopyField label="Install" value={git.install} />}
    </SettingRow>
  )
}
