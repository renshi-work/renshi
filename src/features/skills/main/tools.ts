import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { settingsLink } from '../../../shared/core/settings-links'
import { isNoProject, NO_PROJECT } from '../../../shared/core/no-project'
import type { ProjectScope } from '../../../shared/core/project-scope'
import { text, toolRegistrar, type ToolResult } from '../../../main/tools/registrar'
import {
  OWN_SKILL_NAME,
  SKILL_NAME,
  SKILLS_PLUGIN,
  allSkills,
  replacedSkill,
  skillAppliesTo,
  skillEnabled,
  skillParameters,
  skillPlaceholders,
  type AppSkill,
  type SkillAction,
  type SkillSettings as Settings
} from '../shared'

/** The skill tools of the agent's `settings` server, in their registration order (core's access.ts lists them). */
export const SKILL_TOOLS = ['list_skills', 'read_skill', 'create_skill', 'edit_skill', 'set_skill_enabled', 'set_skill_values'] as const

export type SkillToolName = (typeof SKILL_TOOLS)[number]

/** One change a skill tool asks for: core's `settingsWriter` checks it, asks the user, then applies the action. */
export interface SkillChange {
  tool: SkillToolName
  /** `project`: this session's project only (no question in a full-access chat). `app`: every project, always asked. */
  scope: 'app' | 'project'
  /** Asked even in a full-access chat: a project change that reaches further (a skill leaving All projects). */
  alwaysAsk?: true
  /** One plain line: what changes, shown in the approval. */
  change: string
  /** The full value when `change` shortens it (a skill's text). */
  detail?: string
  action: SkillAction
}

/** Whose a skill is, in words. */
const originOf = (skill: AppSkill) => (skill.app ? `${skill.app.name}'s` : 'built-in')

/** What the skill tools need from the chat whose agent calls them (core's settings server gives it, main/tools/settings-server). */
export interface SkillToolsHost {
  /** The session's project folder. */
  readonly project: string
  /** The settings as they are now, with the skills of the apps this chat gets. */
  settings(): Settings
  /** Checked, approved by the user, then applied; throws (declined, refused) with the words the agent gets. */
  write(change: SkillChange): Promise<unknown>
}

const parameter = z.object({
  name: z.string().describe('The placeholder\'s name, as in {{name}}'),
  description: z.string().optional().describe('What value to give, shown next to the field in project settings'),
  default: z.string().optional().describe('Used when a project gives no value')
})

/**
 * What a skill holds, field by field, as create_skill and edit_skill take it. A new field of
 * `AppSkill` has to be added here (or the build fails), so the agent can always set it.
 */
const skillFields = {
  name: z.string().regex(SKILL_NAME).describe('Lowercase letters, digits and hyphens, e.g. "log-in-as-admin"'),
  description: z
    .string()
    .min(1)
    .describe('When to use it: the agent decides from this alone whether to load the skill. Name the situations and words that should trigger it.'),
  body: z.string().describe('Markdown instructions. {{name}} placeholders take a value per project (set_skill_values).'),
  parameters: z.array(parameter).describe("The placeholders' descriptions and defaults")
} satisfies Record<Exclude<keyof AppSkill, 'id' | 'builtin' | 'app' | 'files'>, z.ZodType>

/** The projects a skill is in (`Settings.skillProjects`), as create_skill, edit_skill and set_skill_enabled take them. */
const projectsField = z.enum(['this', 'all']).describe('"this" = only this session\'s project, "all" = every project')

/**
 * The skill library (Settings → Skills) for the agent: reading every skill as the user sees it
 * (placeholders unfilled, switched-off ones too), creating and editing the user's skills,
 * customizing a built-in or an app's one (a copy with its name replaces it), switching them on and off and
 * giving this project's values. Writes are settings actions; each one is approved by the user.
 * Never deletes: the user does that in Settings.
 */
export function registerSkillTools(server: McpServer, host: SkillToolsHost) {
  const register = toolRegistrar(server)
  const tool = <S extends z.ZodRawShape>(name: SkillToolName, description: string, inputSchema: S, handler: (args: z.infer<z.ZodObject<S>>) => Promise<ToolResult>) =>
    register(name, description, inputSchema, handler)
  const write = (change: SkillChange) => host.write(change)
  const project = host.project
  const getSettings = () => host.settings()

  /** The skill an agent means by `name`: the user's (which may replace another), else the built-in or the app's. */
  const find = (name: string, settings: Settings = getSettings()): AppSkill => {
    const skill = allSkills(settings).find((s) => s.name === name.trim())
    if (!skill) throw new Error(`No skill named "${name}". Skills: ${allSkills(settings).map((s) => s.name).join(', ') || 'none'}.`)
    return skill
  }
  /** The projects of a skill in words; `scope`: its entry of `skillProjects`, none for every project. */
  const scopeLabel = (scope: ProjectScope | undefined) =>
    !scope || scope.all
      ? 'all projects'
      : !scope.projects.length
        ? 'no project'
        : scope.projects.length === 1 && scope.projects[0] === project
          ? 'this project'
          : scope.projects.map((p) => basename(p)).join(', ')
  const scopeOf = (skill: AppSkill, settings: Settings = getSettings()) => settings.skillProjects?.[skill.id]
  /** A No-project session has no project of its own to give a skill or values to. */
  const noProject = isNoProject(project)
  const refuseNoProject = () => {
    if (noProject) throw new Error('This session belongs to no project: a skill here is for all projects, and has no values of its own.')
  }
  /** "this": this project alone; "all": every project (the last selection kept); none: as it is. */
  const projectsFor = (choice: 'this' | 'all' | undefined): ProjectScope | undefined => {
    if (choice === 'all') return { all: true, projects: [] }
    if (choice === 'this') {
      refuseNoProject()
      return { all: false, projects: [project] }
    }
    return undefined
  }
  /** The placeholders this project has no value (nor default) for. */
  const missingValues = (skill: AppSkill, settings: Settings = getSettings()) => {
    const values = settings.projects[project]?.skillValues?.[skill.id] ?? {}
    return skillParameters(skill)
      .filter((p) => !values[p.name]?.trim() && !p.default?.trim())
      .map((p) => p.name)
  }
  const after = (skill: AppSkill, scope: ProjectScope | undefined) => {
    const missing = missingValues(skill)
    const note = missing.length ? ` This project has no value for ${missing.map((m) => `{{${m}}}`).join(', ')}: ask the user, then set_skill_values.` : ''
    return `${settingsLink({ kind: 'skill', id: skill.id })}. It reaches the agents of ${scopeLabel(scope)} from their next message (Claude: /${SKILLS_PLUGIN}:${skill.name}).${note}`
  }

  tool(
    'list_skills',
    "List Renshi's skills (Settings → Skills), the ones switched off and those of other projects included: name, whose it is (the user's, built-in or an app's), on or off, which projects, parameters with this project's values, and a settings link each. These are Renshi skills, not files in .claude/skills.",
    {},
    async () => {
      const settings = getSettings()
      const lines = ['# Skills', '']
      for (const skill of allSkills(settings)) {
        const replaced = replacedSkill(settings, skill)
        const kind = skill.builtin || skill.app ? originOf(skill) : replaced ? `yours, replacing ${replaced.app ? `${originOf(replaced)} own` : 'the built-in one'}` : 'yours'
        const on = skillEnabled(settings, skill) ? 'on' : 'OFF'
        const here = skillAppliesTo(settings, skill, project) ? '' : ' (not in this project)'
        lines.push(`- **${skill.name}** (${kind}, ${on}, ${scopeLabel(scopeOf(skill, settings))}${here}): ${skill.description}`, `  Settings: ${settingsLink({ kind: 'skill', id: skill.id })}`)
        const values = settings.projects[project]?.skillValues?.[skill.id] ?? {}
        const parameters = skillParameters(skill)
        if (parameters.length) {
          lines.push(
            `  Parameters: ${parameters.map((p) => `{{${p.name}}} = ${values[p.name]?.trim() ? `"${values[p.name]}"` : p.default?.trim() ? `default "${p.default}"` : 'MISSING'}`).join('; ')}`
          )
        }
      }
      return text(lines.join('\n'))
    }
  )

  tool(
    'read_skill',
    "Read one skill in full, as the user edits it: description, which projects, parameters (description, default, this project's value), the instructions with their {{placeholders}} unfilled and the files beside them.",
    { name: z.string() },
    async ({ name }) => {
      const settings = getSettings()
      const skill = find(name, settings)
      const values = settings.projects[project]?.skillValues?.[skill.id] ?? {}
      const fence = '````'
      return text(
        [
          `# ${skill.name}`,
          `- ${skill.builtin || skill.app ? `${skill.app ? `The app ${skill.app.name}'s` : 'Built-in'} (read-only: edit_skill makes the user's copy, which replaces it)` : 'The user\'s skill'}; ${skillEnabled(settings, skill) ? 'on' : 'switched off'}; ${scopeLabel(scopeOf(skill, settings))}`,
          `- Description: ${skill.description}`,
          ...skillParameters(skill).map(
            (p) => `- Parameter {{${p.name}}}${p.description ? `: ${p.description}` : ''}${p.default ? ` (default "${p.default}")` : ''}; this project: ${values[p.name]?.trim() ? `"${values[p.name]}"` : 'no value'}`
          ),
          `- Settings: ${settingsLink({ kind: 'skill', id: skill.id })}`,
          '',
          `${fence}markdown`,
          skill.body,
          fence,
          ...Object.entries(skill.files ?? {}).flatMap(([file, content]) => ['', `## ${file}`, `${fence}`, content, fence])
        ].join('\n')
      )
    }
  )

  tool(
    'create_skill',
    "Create a Renshi skill (follow the write-skill skill for how to write a good one). To change an existing skill, or customize a built-in or an app's one, use edit_skill instead. The user approves it first, and it reaches the agents from their next message.",
    { ...skillFields, name: skillFields.name.regex(OWN_SKILL_NAME, 'a new skill has no app before its name'), projects: projectsField.optional().describe('Default "this"'), parameters: skillFields.parameters.optional() },
    async ({ name, description, body, projects = noProject ? 'all' : 'this', parameters }) => {
      const settings = getSettings()
      if (allSkills(settings).some((s) => s.name === name)) throw new Error(`There is already a skill named "${name}": change it with edit_skill (a built-in or an app's one gets your copy).`)
      const skill: AppSkill = { id: randomUUID(), name, description, body, parameters }
      // No entry is every project.
      const scope = projects === 'all' ? undefined : projectsFor(projects)
      checkParameters(skill)
      await write({
        tool: 'create_skill',
        scope: 'app',
        change: `Create the skill ${name} for ${scopeLabel(scope)}`,
        detail: `${description}\n\n${body}`,
        action: { type: 'skill.save', skill, ...(scope && { projects: scope }) }
      })
      return text(`Created the skill ${name}: ${after(skill, scope)}`)
    }
  )

  tool(
    'edit_skill',
    "Change a skill: its description, instructions (targeted `edits`, or a whole new `body`), name, projects or parameters. Read it first with read_skill. Editing a built-in or an app's skill saves the user's copy under the same name, with its files, which replaces it (deleting the copy in Settings brings the original back). The user approves the change first.",
    {
      name: z.string().describe('The skill to change, by its current name'),
      edits: z
        .array(z.object({ old: z.string().describe('Exact text of the instructions, found exactly once'), new: z.string() }))
        .optional()
        .describe('Targeted changes to the instructions, applied in order; the user approves each replaced passage'),
      body: skillFields.body.optional().describe('The whole new instructions, instead of edits'),
      description: skillFields.description.optional(),
      newName: skillFields.name.optional(),
      projects: projectsField.optional().describe('Omit to keep the projects it has'),
      parameters: skillFields.parameters.optional().describe('Replaces the parameter list')
    },
    async ({ name, edits, body, description, newName, projects, parameters }) => {
      const settings = getSettings()
      const current = find(name, settings)
      if (edits?.length && body !== undefined) throw new Error('Give either edits or a whole body, not both.')
      let nextBody = body ?? current.body
      for (const edit of edits ?? []) {
        const count = nextBody.split(edit.old).length - 1
        if (count !== 1) throw new Error(`An edit's old text is found ${count} times in the instructions; it must be found exactly once. Quote more of the surrounding text.`)
        nextBody = nextBody.replace(edit.old, () => edit.new)
      }
      const copy = !!current.builtin || !!current.app
      const skill: AppSkill = {
        id: copy ? randomUUID() : current.id,
        name: newName ?? current.name,
        description: description ?? current.description,
        body: nextBody,
        parameters: parameters ?? current.parameters,
        files: current.files
      }
      if (copy && skill.name !== current.name) throw new Error('A copy of a built-in or an app’s skill keeps its name (that is how it replaces it); rename it in Settings if you want both.')
      // A copy takes the original's projects; "all" keeps the last selection.
      const before = scopeOf(current, settings)
      const chosen = projectsFor(projects)
      const scope = chosen ?? (copy ? before : undefined)
      const shown = chosen?.all ? undefined : (chosen ?? before)
      checkParameters(skill)
      const what = [
        newName && newName !== current.name && `rename it to ${newName}`,
        description !== undefined && description !== current.description && 'new description',
        (edits?.length || body !== undefined) && (edits?.length ? `${edits.length} change${edits.length === 1 ? '' : 's'} to the instructions` : 'new instructions'),
        projects !== undefined && `for ${scopeLabel(shown)}`,
        parameters !== undefined && 'parameters'
      ].filter(Boolean)
      if (!what.length) throw new Error('Nothing to change.')
      const detail = [
        description !== undefined && description !== current.description && `Description:\n${description}`,
        edits?.length && edits.map((e, i) => `Change ${i + 1}\n− ${e.old.replace(/\n/g, '\n− ')}\n+ ${e.new.replace(/\n/g, '\n+ ')}`).join('\n\n'),
        body !== undefined && `Instructions:\n${body}`
      ]
        .filter(Boolean)
        .join('\n\n')
      await write({
        tool: 'edit_skill',
        scope: 'app',
        change: copy ? `Customize ${current.app ? originOf(current) : 'the built-in'} skill ${current.name} (your copy replaces it): ${what.join(', ')}` : `Edit the skill ${current.name}: ${what.join(', ')}`,
        detail: detail || undefined,
        action: { type: 'skill.save', skill, ...(scope && { projects: scope }) }
      })
      return text(`${copy ? 'Saved your copy of' : 'Changed'} the skill ${skill.name}: ${after(skill, shown)}`)
    }
  )

  tool(
    'set_skill_enabled',
    "Switch a skill on or off (built-in and apps' ones too): for every project (default), or for this session's project only (projects \"this\"; off there keeps it in the other projects it is in, and when it was on All projects, sessions with no project and projects added later no longer get it). A switched-off skill stays in Settings and can be switched back on. The user approves the change first.",
    { name: z.string(), enabled: z.boolean(), projects: projectsField.optional().describe('Default "all": the skill\'s own switch, for every project') },
    async ({ name, enabled, projects = 'all' }) => {
      const skill = find(name)
      if (projects === 'this') {
        refuseNoProject()
        // Off under All projects goes to Selected projects: No project and projects added later lose it too, so it is always asked.
        const leavesAll = !enabled && skillAppliesTo(getSettings(), skill, NO_PROJECT)
        const change = `Switch the skill ${skill.name} ${enabled ? 'on' : 'off'} in this project${leavesAll ? ' (it leaves All projects: sessions with no project and projects added later no longer get it)' : ''}`
        await write({ tool: 'set_skill_enabled', scope: 'project', ...(leavesAll && { alwaysAsk: true as const }), change, action: { type: 'skill.project', id: skill.id, project, on: enabled } })
        const off = enabled && !skillEnabled(getSettings(), skill) ? ' It is still switched off for every project: set_skill_enabled with projects "all" switches it on.' : ''
        return text(`${change}: ${settingsLink({ kind: 'skill', id: skill.id })}. Agents see it from their next message.${off}`)
      }
      const change = `Switch the skill ${skill.name} ${enabled ? 'on' : 'off'}`
      await write({ tool: 'set_skill_enabled', scope: 'app', change, action: { type: 'skill.enable', id: skill.id, enabled } })
      return text(`${change}: ${settingsLink({ kind: 'skill', id: skill.id })}. Agents see it from their next message.`)
    }
  )

  tool(
    'set_skill_values',
    "Give this project's values for a skill's {{placeholders}} (empty = back to the default). Values are stored in plain settings: for a password or token, put a variable's NAME in the value and declare the variable instead. The user approves the change first.",
    { name: z.string(), values: z.record(z.string(), z.string()).describe('Placeholder name → value') },
    async ({ name, values }) => {
      refuseNoProject()
      const skill = find(name)
      const known = skillPlaceholders(skill.body)
      const unknown = Object.keys(values).filter((k) => !known.includes(k))
      if (unknown.length) throw new Error(`${skill.name} has no placeholder ${unknown.map((u) => `{{${u}}}`).join(', ')}. Placeholders: ${known.map((k) => `{{${k}}}`).join(', ') || 'none'}.`)
      const change = `Values of the skill ${skill.name} in this project: ${Object.entries(values)
        .map(([k, v]) => `${k} = ${v.trim() ? `"${v.length > 60 ? `${v.slice(0, 60)}…` : v}"` : 'the default'}`)
        .join(', ')}`
      await write({ tool: 'set_skill_values', scope: 'project', change, action: { type: 'skill.values', id: skill.id, project, values } })
      return text(`${change}. Settings: ${settingsLink({ kind: 'skill', id: skill.id })}`)
    }
  )
}

/** Parameters must be placeholders of the body. */
function checkParameters(skill: AppSkill) {
  const placeholders = skillPlaceholders(skill.body)
  const stray = (skill.parameters ?? []).filter((p) => !placeholders.includes(p.name))
  if (stray.length) throw new Error(`Parameters ${stray.map((p) => p.name).join(', ')} are not used in the instructions as {{name}}.`)
}
