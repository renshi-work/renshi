import { useState } from 'react'
import { FolderOpenIcon, FolderSearchIcon, GitBranchIcon, GitBranchPlusIcon, RefreshCwIcon, Trash2Icon, XIcon } from 'lucide-react'
import { defaultEnvironment, projectEnvironments } from '../../../shared/core/environments'
import type { ProjectSettings, ProjectTextField } from '../../../shared/core/projects'
import { envScope, resolveVariable, scopeVars, variableTable, type VariableScope } from '../../../shared/variables'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { Switch } from '@renshi/design/components/switch'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renshi/design/components/tabs'
import { DraftInput } from '@/settings/DraftInput'
import { DraftTextarea } from '@/settings/DraftTextarea'
import { ProjectBrowserIdentities } from '../../../features/browsers/renderer'
import { ProjectEnvironments } from '@/settings/ProjectEnvironments'
import { ProjectSkills } from '../../../features/skills/renderer'
import { ProjectTracingTab } from '../../../features/tracing/renderer'
import { SettingRow } from '@/settings/SettingRow'
import { SettingRows } from '@/settings/SettingsPage'
import type { AvailableVariable } from '@/settings/VariableSelect'
import { VariablesGrid, type VariableFocus } from '@/settings/VariablesGrid'
import { ProjectAvatar, projectColorClass } from '@/components/ProjectAvatar'
import { useProjects } from '@/hooks/use-projects'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { projectName } from '@/lib/sessions'
import { initials, PROJECT_COLOR_NAMES, projectAvatar } from '@/lib/project-avatar'
import type { SettingsPageId } from '@/settings/page-ids'
import { cn } from '@/lib/utils'
import { testsClient } from '../../../features/tests/renderer'
import { projectsClient, systemClient } from '@/lib/clients'
import { report } from '@/lib/report'

type ProjectTab = 'project' | 'variables' | 'browser' | 'tracing'

/**
 * Where a settings link lands: `var:<NAME>:<scope>` opens that cell of the Variables tab,
 * `tab:variables` and `project-env` (settings search) the tab, `tab:browser` and the `project-identities` rows
 * the Browser tab, `tab:tracing` and the `project-tracing` rows the Tracing tab, any other row the Project tab.
 */
function parseTarget(id: string, nonce: number): { tab: ProjectTab; focus?: VariableFocus } {
  if (id.startsWith('var:')) {
    const rest = id.slice(4)
    const colon = rest.indexOf(':')
    const key = colon === -1 ? rest : rest.slice(0, colon)
    const scope = (colon === -1 ? 'project' : rest.slice(colon + 1)) as VariableScope
    return { tab: 'variables', focus: { key, scope, nonce } }
  }
  if (id === 'tab:browser' || id.startsWith('project-identities')) return { tab: 'browser' }
  if (id === 'tab:tracing' || id.startsWith('project-tracing')) return { tab: 'tracing' }
  return { tab: id === 'tab:variables' || id === 'project-env' ? 'variables' : 'project' }
}

export function ProjectSettingsPage({
  cwd,
  target,
  onRemove,
  onNavigate
}: {
  cwd: string
  /** A row or variable cell to show (settings search, a link from the agent). */
  target?: { id: string; nonce: number }
  onRemove: (path: string) => void
  /** Another Settings page, and the row or item to show there (`identity:<id>` on Browser). */
  onNavigate: (page: SettingsPageId, target?: string) => void
}) {
  const settings = useSettings()
  const info = useProjects().find((p) => p.path === cwd)
  const project = settings.projects[cwd] ?? {}
  /** Text settings; '' clears one. */
  const save = (fields: Partial<Pick<ProjectSettings, ProjectTextField>>) => saveSettings({ type: 'project.fields', project: cwd, fields })

  // Set while rendering, so the tab holding the target row is mounted when Settings scrolls to it.
  const [tab, setTab] = useState<ProjectTab>(() => (target ? parseTarget(target.id, target.nonce).tab : 'project'))
  const [focus, setFocus] = useState<VariableFocus>()
  const [seenTarget, setSeenTarget] = useState<number>()
  if (target && target.nonce !== seenTarget) {
    setSeenTarget(target.nonce)
    const parsed = parseTarget(target.id, target.nonce)
    setTab(parsed.tab)
    if (parsed.focus) setFocus(parsed.focus)
  }
  const openVariable = (key: string, environmentId: string) => {
    setTab('variables')
    setFocus({ key, scope: envScope(environmentId), nonce: Date.now() })
  }
  const missing = variableTable(settings, cwd).filter((r) => Object.values(r.cells).some((c) => c.state === 'missing')).length
  /** What an environment's sessions get, for the HTTP sign-in pickers: each name at its narrowest scope. */
  const variablesFor = (environmentId: string): AvailableVariable[] => {
    const found = new Map<string, AvailableVariable>()
    const scopes: [VariableScope, AvailableVariable['source']][] = [
      ['global', 'global'],
      ['project', 'project'],
      [envScope(environmentId), 'environment']
    ]
    for (const [scope, source] of scopes) {
      for (const v of scopeVars(settings, cwd, scope)) {
        const key = v.key.trim()
        if (key) found.set(key, { key, source, empty: !('value' in resolveVariable(settings, cwd, environmentId, key)) })
      }
    }
    return [...found.values()].sort((a, b) => a.key.localeCompare(b.key))
  }
  const avatarLetters = projectAvatar(info?.name ?? projectName(cwd), cwd, project.avatar).letters
  const git = !!info?.git
  const tests = info?.tests
  // The one sessions use: the saved choice while it still exists, else the shallowest.
  const testConfig = project.testConfig && tests?.configs.includes(project.testConfig) ? project.testConfig : tests?.configs[0]
  const [detecting, setDetecting] = useState(false)
  const pickAppRepository = async () => {
    const folder = await systemClient.pickFolder()
    if (folder) save({ appRepository: folder })
  }


  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-8 pt-8 pb-16">
      <div className="flex items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <ProjectAvatar path={cwd} size="md" />
            <span className="truncate">{projectName(cwd)}</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            <span className="font-mono text-xs">{cwd}</span>
            {info?.github && <span className="block">github.com/{info.github}</span>}
            {info && !info.git && <span className="block">Not a git repository: sessions work directly in this folder.</span>}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => report(projectsClient.reveal(cwd), 'Could not show the project folder')}>
            <FolderOpenIcon data-icon="inline-start" />
            Open folder
          </Button>
        </div>
      </div>
      <Tabs value={tab} onValueChange={(value) => setTab(value as ProjectTab)} className="gap-4">
        <TabsList variant="line">
          <TabsTrigger value="project">Project</TabsTrigger>
          <TabsTrigger value="variables">
            Variables
            {missing > 0 && <Badge variant="warning">{missing}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="browser">Browser</TabsTrigger>
          <TabsTrigger value="tracing">Tracing</TabsTrigger>
        </TabsList>
        <TabsContent value="tracing">
          <ProjectTracingTab cwd={cwd} onOpenTracing={() => onNavigate('tracing')} />
        </TabsContent>
        <TabsContent value="browser">
          <SettingRows>
            <SettingRow id="project-identities" stacked label="Identities">
              <ProjectBrowserIdentities cwd={cwd} onOpen={(identity) => onNavigate('browser', identity && `identity:${identity}`)} />
            </SettingRow>
          </SettingRows>
        </TabsContent>
        <TabsContent value="variables">
          <VariablesGrid cwd={cwd} focus={focus} />
        </TabsContent>
        <TabsContent value="project">
          <SettingRows>
            <SettingRow
              id="project-environments"
              stacked
              label="Environments"
              description="Where the app under test runs, for example Local, Staging and Production. Each session runs against one: its browser opens the URL and its variables are set; a separate copy starts from the environment’s branch."
            >
              <ProjectEnvironments
                cwd={cwd}
                branches={git}
                environments={projectEnvironments(project)}
                defaultEnvironment={defaultEnvironment(project).id}
                variablesFor={variablesFor}
                onOpenVariable={openVariable}
                onOpenVariables={() => setTab('variables')}
              />
            </SettingRow>
            <SettingRow
              id="project-skills"
              stacked
              label="Skills"
              description="Skills from Settings → Skills that this project’s sessions get. Fill in the values their placeholders take here, for example the admin account of this app; a skill with a value missing is still loaded, but the agent is told to ask for it."
            >
              <ProjectSkills cwd={cwd} project={project} onManage={() => onNavigate('skills')} />
            </SettingRow>
            <SettingRow
              id="project-app-repo"
              label="App repository"
              description={
                project.appRepository ? (
                  <>
                    <span className="block truncate font-mono text-xs">{project.appRepository}</span>
                    The agent may read the app’s source there when it needs to, but does not change it.
                  </>
                ) : (
                  'Optional. When this project holds tests and the app lives in another repository, choose the app’s local checkout: the agent may read its source to investigate.'
                )
              }
            >
              {project.appRepository && (
                <Button variant="ghost" size="icon-sm" title="Forget the app repository" onClick={() => save({ appRepository: '' })}>
                  <XIcon />
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void pickAppRepository()}>
                <FolderSearchIcon data-icon="inline-start" />
                {project.appRepository ? 'Change…' : 'Choose…'}
              </Button>
            </SettingRow>
            <SettingRow
              id="project-notes"
              stacked
              label="Project instructions"
              description="At the end of the agent's instructions in every chat of this project, whatever its profile: test accounts, flows that matter, areas to stay out of."
            >
              <DraftTextarea
                key={project.instructions}
                value={project.instructions ?? ''}
                placeholder={'Sign in as qa@example.com / password123.\nCheckout is the critical flow. Never place real orders.'}
                onCommit={(instructions) => save({ instructions })}
              />
            </SettingRow>
            {info?.git && (
              <SettingRow
                id="project-worktrees"
                stacked
                label="Default for new sessions"
                description="Current branch works in this folder, on the branch checked out in it. New branch gives each session its own branch in a separate copy (a git worktree). Each new session can still pick the other one; existing sessions stay where they are."
              >
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={project.worktrees === false ? 'folder' : 'copy'}
                  onValueChange={(v) => v && saveSettings({ type: 'project.worktrees', project: cwd, separateCopy: v === 'copy' })}
                >
                  <ToggleGroupItem value="folder">
                    <GitBranchIcon data-icon="inline-start" />
                    Current branch
                  </ToggleGroupItem>
                  <ToggleGroupItem value="copy">
                    <GitBranchPlusIcon data-icon="inline-start" />
                    New branch
                  </ToggleGroupItem>
                </ToggleGroup>
              </SettingRow>
            )}
            {git && (
              <SettingRow
                id="project-setup"
                stacked
                label="Setup script"
                description={
                  <>
                    Runs in each new separate copy before the agent starts, for example to install dependencies or copy files git does not track. It never runs in the project folder.{' '}
                    <code className="font-mono text-xs">$RENSHI_ROOT_PATH</code> is the project folder; the session’s variables are set.
                  </>
                }
              >
                <DraftTextarea
                  key={project.setupScript}
                  value={project.setupScript ?? ''}
                  placeholder={'cp "$RENSHI_ROOT_PATH/.env" .\npnpm install'}
                  onCommit={(setupScript) => save({ setupScript })}
                  mono
                />
              </SettingRow>
            )}
            <SettingRow
              id="project-tests"
              label="Playwright tests"
              description={
                info?.tests
                  ? 'Found in this project: sessions get Test Cases and Batches tabs to list the tests, run a selection and hand the results to the agent.'
                  : 'No playwright.config file was found in this project. Once there is one, sessions get Test Cases and Batches tabs.'
              }
            >
              <div className="flex items-center gap-2">
                {tests && tests.configs.length > 1 && (
                  <Select value={testConfig} onValueChange={(testConfig) => save({ testConfig })}>
                    <SelectTrigger className="w-56 font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {tests.configs.map((config) => (
                        <SelectItem key={config} value={config} className="font-mono text-xs">
                          {config}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                {tests?.configs.length === 1 && <code className="font-mono text-xs text-muted-foreground">{tests.configs[0]}</code>}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={detecting}
                  onClick={() => {
                    setDetecting(true)
                    report(testsClient.detect(cwd).finally(() => setDetecting(false)), 'Could not detect the tests')
                  }}
                >
                  <RefreshCwIcon data-icon="inline-start" />
                  Detect again
                </Button>
              </div>
            </SettingRow>
            <SettingRow
              id="project-run"
              label="Run command"
              description="Started in the session's terminal by the Run button, for example the app's dev server, with the session environment's variables set."
            >
              <DraftInput key={project.runScript} value={project.runScript ?? ''} placeholder="pnpm dev" onCommit={(runScript) => save({ runScript })} />
            </SettingRow>
            <SettingRow id="project-avatar" label="Avatar" description="Before the project’s name in the sidebar, the project menu and the session header.">
              <DraftInput
                key={project.avatar?.letters}
                aria-label="Avatar letters"
                className="w-14 text-center"
                value={project.avatar?.letters ?? ''}
                placeholder={initials(info?.name ?? projectName(cwd)) || '?'}
                onCommit={(letters) => saveSettings({ type: 'project.avatar', project: cwd, letters })}
              />
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                aria-label="Avatar colour"
                value={String(project.avatar?.color ?? 0)}
                onValueChange={(v) => v && saveSettings({ type: 'project.avatar', project: cwd, color: Number(v) })}
              >
                <ToggleGroupItem value="0" title="Automatic">
                  Auto
                </ToggleGroupItem>
                {PROJECT_COLOR_NAMES.map((name, i) => (
                  <ToggleGroupItem key={name} value={String(i + 1)} title={name} aria-label={name}>
                    <span className={cn('flex size-4 items-center justify-center rounded-sm font-mono text-3xs leading-none font-bold', projectColorClass(i + 1))}>
                      {avatarLetters}
                    </span>
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </SettingRow>
            <SettingRow id="project-pinned" label="Pinned" description="Kept at the top of the project menu.">
              <Switch checked={!!project.pinned} onCheckedChange={(pinned) => saveSettings({ type: 'project.pin', project: cwd, pinned })} />
            </SettingRow>
            {info && (
              <SettingRow
                id="project-remove"
                label="Remove project"
                description="Deletes this project's sessions and their separate copies. The project folder itself is not touched."
              >
                <Button variant="outline" size="sm" onClick={() => onRemove(cwd)}>
                  <Trash2Icon data-icon="inline-start" />
                  Remove…
                </Button>
              </SettingRow>
            )}
          </SettingRows>
        </TabsContent>
      </Tabs>
    </div>
  )
}
