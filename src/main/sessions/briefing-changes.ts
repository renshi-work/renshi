/**
 * What changed between the briefing an agent knows and the one it would get now (docs/adr/0010). Pure: `briefing.ts`
 * builds the sections and their facts, `Chat` keeps what its agent knows and decides when the notes go out.
 */
import { isBuiltinSkill } from '../../features/skills/shared'
import type { ContextChange, ContextSkill, ContextVariable } from '../../shared/core/context'

/** The briefing's sections, in the order they are written. */
const SECTION_IDS = [
  'profile',
  'browsers',
  'tools',
  'settings',
  'captures',
  'artifacts',
  'results',
  'user',
  'workspace',
  'computer',
  'environment',
  'tests',
  'signIns',
  'chats',
  'variables',
  'context',
  'skills',
  'appRepository',
  'instructions'
] as const

export type SectionId = (typeof SECTION_IDS)[number]

/** JSON, so a saved briefing compares with a new one. Never a secret's value. */
export type Facts = { [key: string]: unknown }

/** How to use the variables: the paragraphs of the Variables section said only when a variable needs them. */
export type VariableRules = { secret?: string; plain?: string; empty?: string }

type BookmarkFact = { name: string; url: string; description?: string }

/**
 * Each section's facts; a section that is not here has none. Some are kept without being compared, as the agent never
 * sees them or they are Renshi's wording: each section's rule (`RULES`) says what counts as a change. Their lists are sets: their
 * order says nothing.
 */
export type SectionFacts = {
  browsers: {
    /**
     * `extensions`: the ones on, usable by the agent or hidden from it (absent when none). The bookmarks listed (the
     * first `AGENT_BOOKMARKS`), and how many more are left out (absent when none).
     */
    identities: { name: string; description?: string; bookmarks: BookmarkFact[]; moreBookmarks?: number; extensions?: { usable: string[]; hidden: string[] } }[]
    privateBookmarks: BookmarkFact[]
    morePrivateBookmarks?: number
  }
  /** `pages`: the line on the items the installed apps can show. */
  tools: { connectors: { name: string; label: string; building?: true; about?: string }[]; pages?: string }
  user: { name: string }
  /**
   * `shared`: other chats work in this separate copy, which decides who commits (in the project folder the rules never depend
   * on it). `deployed`: the environment's branch, only when the folder is on another one.
   */
  workspace: { place: 'worktree' | 'folder'; branch?: string; shared?: boolean; peers?: { title: string; agent: string }[]; deployed?: string }
  /** `id` tells a renamed environment from another one. `branch`: not in a worktree, which says the branch it was made from. */
  environment: { id?: string; name?: string; branch?: string; url?: string }
  tests: { config: string }
  /** The names of the variables holding the credentials, never their values. */
  signIns: { signIns: { place: string; usernameVariable: string; passwordVariable: string }[] }
  /** `browsers`: another chat drives browsers too. */
  chats: { slot: number; name: string; others: { slot: number; name: string; agent: string }[]; browsers: boolean }
  variables: { variables: ContextVariable[]; rules: VariableRules }
  /** The file holding the chat's briefing: a branch has its own, its conversation names the source's. */
  context: { file: string }
  /** `content`: a hash of the files the agent reads. `dir`: where they are, for a session with a folder of its own (`skillsPluginDir`). */
  skills: { skills: (ContextSkill & { content: string })[]; dir?: string }
  appRepository: { path: string }
  instructions: { text: string }
}

export interface BriefingSection {
  id: SectionId
  /** As the agent reads it, heading included; "" when the section has facts but says nothing (skills an agent loads itself). */
  text: string
  /** What the section states that may change during a conversation. Unset: wording only, never reported. */
  facts?: Facts
}

/** A chat's briefing: the sections it has (one that says nothing and has no facts is left out). Saved with the chat. */
export interface Briefing {
  sections: BriefingSection[]
}

export interface BriefingChange {
  section: SectionId
  /** What the agent reads: one or more sentences, or the section's new text marked as replacing the earlier one. */
  note: string
  /** For the Context tab's list of what goes with the next message. */
  pending: ContextChange[]
  /** What the thread's line names ("environment URL", "project instructions"); unset for what the user did not set (a branch, a chat). */
  line?: string
}

/** The whole briefing as the agent reads it. */
export const briefingText = (briefing: Briefing): string => briefing.sections.map((s) => s.text).join('').trimStart()

/** A section as a briefing has it, its facts typed; undefined when the briefing has none, or only wording. */
function sideOf<K extends keyof SectionFacts>(briefing: Briefing, id: K): Side<SectionFacts[K]> | undefined {
  const section = briefing.sections.find((s) => s.id === id)
  return section?.facts && { text: section.text, facts: section.facts as SectionFacts[K] }
}

/** The facts a briefing states in section `id`. */
export const factsOf = <K extends keyof SectionFacts>(briefing: Briefing, id: K): SectionFacts[K] | undefined => sideOf(briefing, id)?.facts

/**
 * The sections whose facts differ, in the briefing's order (one gone included). `unsure`: sections the agent may have
 * heard otherwise than `known` says: told whole, also when nothing differs.
 */
export function briefingChanges(known: Briefing, now: Briefing, unsure: readonly SectionId[] = []): BriefingChange[] {
  const change = <K extends keyof SectionFacts>(section: K): BriefingChange[] => {
    const before = sideOf(known, section)
    const after = sideOf(now, section)
    const told = before || after ? RULES[section](before, after) : undefined
    const { title, label = title } = TITLES[section]
    // The skills an agent loads itself: its briefing lists none, so only what changed can be said.
    const silent = after && !after.text.trim()
    if (!unsure.includes(section) || (told && silent)) return told ? [{ section, ...told }] : []
    const note = silent ? `The "${title}" you have now are the ones your own list shows.` : newText(title, true, after)
    return [{ section, pending: [pend(label)], ...told, note }]
  }
  return SECTION_IDS.flatMap((id) => (id in RULES ? change(id as keyof SectionFacts) : []))
}

/** What the agent knows once `changes` were told: their sections as they are now, the others as it knew them. */
export function withChanges(known: Briefing, now: Briefing, changes: BriefingChange[]): Briefing {
  const told = new Set(changes.map((c) => c.section))
  return { sections: SECTION_IDS.flatMap((id) => (told.has(id) ? now : known).sections.filter((s) => s.id === id)) }
}

/** The longest change said in one line with its opening. */
const ONE_LINE = 240

/** The Catch-up note of `changes`, "" for none. */
export function changesNote(changes: BriefingChange[]): string {
  if (!changes.length) return ''
  const notes = changes.map((c) => c.note).join('\n')
  if (notes.length <= ONE_LINE && !notes.includes('\n')) return `Since your last message: ${notes.replace(/^(The|This|No) /, (word) => word.toLowerCase())}`
  return `Since your last message, the app changed this (it replaces what you were told before):\n${notes}`
}

/** `briefing` without the values of the variables that are secrets `now`: it is saved, and a secret's value never is. */
export function withoutSecrets(briefing: Briefing, now: Briefing): Briefing {
  const facts = factsOf(briefing, 'variables')
  const hidden = facts?.variables.filter((v) => !v.secret && v.value !== undefined && factsOf(now, 'variables')?.variables.some((n) => n.key === v.key && n.secret)) ?? []
  if (!facts || !hidden.length) return briefing
  const variables = facts.variables.map((v) => (hidden.includes(v) ? { ...v, value: undefined } : v))
  const text = (section: BriefingSection) => hidden.reduce((all, v) => all.replaceAll(inlineValue(v.value!), '(hidden)'), section.text)
  return { sections: briefing.sections.map((s) => (s.id === 'variables' ? { ...s, text: text(s), facts: { ...facts, variables } } : s)) }
}

// ---- What each section tells --------------------------------------------------

type Side<F> = { text: string; facts: F }
type Told = Omit<BriefingChange, 'section'>
/**
 * What to tell an agent that knows `known` of a section that is now `now` (never both unset); undefined when nothing it
 * would see changed. Sentences state how things are now, so one read twice is harmless; each is on its own line.
 */
type Rule<F> = (known: Side<F> | undefined, now: Side<F> | undefined) => Told | undefined

/** `value` as text: the same whatever the order of its keys and lists (and repeats in them), undefined keys left out. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${[...new Set(value.map(canonical))].sort().join()}]`
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  const entries = Object.entries(value).filter(([, v]) => v !== undefined)
  return `{${entries.map(([key, v]) => `${JSON.stringify(key)}:${canonical(v)}`).sort().join()}}`
}
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b)

/** Items of `list` that `other` has none like. */
const notIn = <T>(list: T[], other: T[]) => list.filter((item) => !other.some((o) => same(item, o)))

/** A detail of the Context tab's list: short, on one line. */
const clip = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > 80 ? `${line.slice(0, 79)}…` : line
}
const pend = (label: string, detail?: string): ContextChange => ({ label, ...(detail && { detail: clip(detail) }) })

/** The whole new text of a section, fenced so that what follows in the message (the user's words) is not read as part of it. */
function newText(title: string, known: unknown, now: { text: string } | undefined): string {
  if (!now) return `The "${title}" section of your instructions no longer applies.`
  const opening = known ? `The "${title}" section of your instructions now says this, in place of what it said before:` : 'Your instructions now have this section too:'
  return `${opening}\n<section>\n${now.text.trim()}\n</section>`
}

/** A section told by its whole new text. `detail`: for the Context tab, when it is short. */
const whole =
  <F>(title: string, label: string, line: string | undefined, detail?: (facts: F) => string): Rule<F> =>
  (known, now) =>
    same(known?.facts, now?.facts)
      ? undefined
      : { note: newText(title, known, now), pending: [pend(label, now ? detail?.(now.facts) : 'removed')], ...(line && { line }) }

const tools: Rule<SectionFacts['tools']> = (known, now) => {
  const before = known?.facts.connectors ?? []
  const after = now?.facts.connectors ?? []
  const added = notIn(after, before)
  const removed = notIn(before, after)
  const moved = [...added, ...removed]
  const pages = known?.facts.pages !== now?.facts.pages
  if (!moved.length && !pages) return undefined
  const gone = removed.filter((c) => !added.some((a) => a.name === c.name))
  // The servers of the app being built comes with the agent's own work: not a setting the user changed.
  const line = moved.some((c) => !c.building) ? 'tools' : pages ? 'installed apps' : undefined
  return {
    note: newText('Other tools', known, now),
    pending: [
      ...(moved.length ? [pend('Tools', [...added.map((c) => c.label), ...gone.map((c) => `${c.label} removed`)].join(', '))] : []),
      ...(pages ? [pend('Installed apps')] : [])
    ],
    ...(line && { line })
  }
}

const user: Rule<SectionFacts['user']> = (known, now) => {
  const name = now?.facts.name
  if (name === known?.facts.name) return undefined
  return { note: name ? `The person you are working with is now called ${name}.` : 'The person you are working with no longer gives a name.', pending: [pend('Your name', name ?? 'removed')] }
}

const workspace: Rule<SectionFacts['workspace']> = (known, now) => {
  const before = known?.facts
  const after = now?.facts
  const branch = before?.branch !== after?.branch
  // By title: a session's agents come and go as its chats run.
  const without = (list: SectionFacts['workspace']['peers'] = [], other: SectionFacts['workspace']['peers'] = []) => list.filter((p) => !other.some((o) => o.title === p.title))
  const started = without(after?.peers, before?.peers)
  const stopped = without(before?.peers, after?.peers)
  const pending = [
    ...(branch && after?.branch ? [pend('Branch', after.branch)] : []),
    ...(started.length || stopped.length
      ? [pend('Other sessions here', [...started.map((p) => `"${p.title}" started`), ...stopped.map((p) => `"${p.title}" stopped`)].join(', '))]
      : [])
  ]
  // Other rules (who commits), not only another fact: the text says them.
  const rules = !before || !after || before.place !== after.place || !!before.shared !== !!after.shared || !before.branch !== !after.branch
  if (rules) return { note: newText('Workspace', known, now), pending }
  const deployed = before.deployed !== after.deployed
  if (!pending.length && !deployed) return undefined
  const notes = [
    branch && `The ${after.place} is now on "${after.branch}".`,
    deployed &&
      (after.deployed
        ? `The environment is deployed from "${after.deployed}", not from this folder's branch: the code here may differ from what runs at its URL.`
        : "This folder's branch no longer differs from one the environment is deployed from."),
    ...started.map((p) => `"${p.title}" (${p.agent}) started working in this folder.`),
    ...stopped.map((p) => `"${p.title}" stopped working in this folder.`)
  ]
  return { note: notes.filter(Boolean).join('\n'), pending }
}

const environment: Rule<SectionFacts['environment']> = (known, now) => {
  const before = known?.facts ?? {}
  const after = now?.facts ?? {}
  const name = before.name !== after.name
  const branch = before.branch !== after.branch
  const url = before.url !== after.url
  // Another environment of the same name, branch and URL reads the same.
  if (!name && !branch && !url) return undefined
  const pending = [
    ...(name || (branch && after.branch) ? [pend('Environment', [name && (after.name ?? 'removed'), branch && after.branch && `branch ${after.branch}`].filter(Boolean).join(', '))] : []),
    ...(branch && !after.branch && !name ? [pend('Environment', 'no branch')] : []),
    ...(url ? [pend('Environment URL', after.url ?? 'removed')] : [])
  ]
  const line = name || branch ? 'environment' : 'environment URL'
  if (!known || !now || !before.name !== !after.name) return { note: newText('Environment', known, now), pending, line }
  const what = after.name ? 'environment' : 'application'
  const notes = [
    name && (before.id === after.id ? `The environment is now named "${after.name}".` : `This session now runs against the "${after.name}" environment.`),
    branch && (after.branch ? `The environment's code is now on the "${after.branch}" branch.` : 'The environment has no branch set now.'),
    url && (after.url ? `The ${what}'s URL is now ${after.url}.` : `The ${what} has no URL now.`)
  ]
  return { note: notes.filter(Boolean).join('\n'), pending, line }
}

const chats: Rule<SectionFacts['chats']> = (known, now) => {
  const before = known?.facts.others ?? []
  const after = now?.facts.others ?? []
  const opened = after.filter((c) => !before.some((b) => b.slot === c.slot))
  const closed = before.filter((b) => !after.some((c) => c.slot === b.slot))
  const kept = after.flatMap((c) => before.filter((b) => b.slot === c.slot).map((was) => ({ ...c, renamed: was.name !== c.name, moved: was.agent !== c.agent })))
  const own = known && now && known.facts.name !== now.facts.name ? now.facts : undefined
  const browsers = !!known && !!now && known.facts.browsers !== now.facts.browsers
  // A branch: its conversation says it is the source chat, which is one of the others now.
  const moved = !!known && !!now && known.facts.slot !== now.facts.slot
  const pending = [
    ...(own ? [pend(`Chat ${own.slot}`, `renamed to "${own.name}"`)] : []),
    ...kept.filter((c) => c.renamed || c.moved).map((c) => pend(`Chat ${c.slot}`, [c.renamed && `renamed to "${c.name}"`, c.moved && `now ${c.agent}`].filter(Boolean).join(', '))),
    ...opened.map((c) => pend(`Chat ${c.slot}`, 'opened')),
    ...closed.map((c) => pend(`Chat ${c.slot}`, 'closed'))
  ]
  if (!pending.length && !browsers && !moved) return undefined
  if (!known || moved) return { note: newText(TITLES.chats.title, known, now), pending }
  const notes = [
    own && `This chat is now named "${own.name}".`,
    ...kept.flatMap((c) => [c.renamed && `Chat ${c.slot} is now named "${c.name}".`, c.moved && `Chat ${c.slot} ("${c.name}") now runs on ${c.agent}.`]),
    ...opened.map((c) => `Chat ${c.slot} "${c.name}" (${c.agent}) was opened in this session.`),
    ...closed.map((c) => `Chat ${c.slot} ("${c.name}") was closed.`),
    !now && 'No other chat is open in this session now.',
    browsers &&
      (now.facts.browsers ? "Other chats drive their own browsers: never use another chat's (list_browsers says whose each is)." : 'No other chat drives browsers now.')
  ]
  return { note: notes.filter(Boolean).join('\n'), pending }
}

/** A variable's value as the agent reads it: on one line, clipped. */
export function inlineValue(value: string): string {
  const flat = value.length > 200 ? `${value.slice(0, 200)}…` : value
  return /[\n`]/.test(flat) ? JSON.stringify(flat) : `\`${flat}\``
}

const quoted = (text: string) => JSON.stringify(text.trim())
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** What changed in a variable the agent knows as `was` (unset: a new one); none when it would read the same. */
function variableNotes(was: ContextVariable | undefined, is: ContextVariable): string[] {
  const name = is.secret ? `${is.key} (secret)` : is.key
  const description = is.description?.trim()
  if (!was) {
    const added = is.empty ? `${name} was added, with no value yet.` : is.secret ? `${name} was added.` : `${name} was added: it is ${inlineValue(is.value ?? '')}.`
    return [description ? `${added} Its description: ${quoted(description)}.` : added]
  }
  const shown = !is.secret && !is.empty
  const value = shown
    ? (was.secret || was.empty || was.value !== is.value) && `${name} is now ${inlineValue(is.value ?? '')}.`
    : !!was.empty !== !!is.empty && (is.empty ? `${name} has no value any more: it is not set.` : `${name} has a value now.`)
  return [
    was.secret !== is.secret && (is.secret ? `${is.key} is now a secret: its value is not shown to you.` : `${is.key} is no longer a secret.`),
    value,
    // Renshi's own (RENSHI_*) are described by the app, not by the user.
    is.source !== 'app' && (was.description?.trim() ?? '') !== (description ?? '') && (description ? `The description of ${is.key} is now ${quoted(description)}.` : `${is.key} has no description any more.`)
  ].filter((note): note is string => !!note)
}

const variables: Rule<SectionFacts['variables']> = (known, now) => {
  const before = known?.facts.variables ?? []
  const after = now?.facts.variables ?? []
  const changed = after.flatMap((v) => {
    const notes = variableNotes(before.find((b) => b.key === v.key), v)
    return notes.length ? [{ variable: v, notes }] : []
  })
  const removed = before.filter((b) => !after.some((v) => v.key === b.key))
  if (!changed.length && !removed.length) return undefined
  // Renshi's own follow the environment, which is named already.
  const names = [...changed.map((c) => c.variable), ...removed].filter((v) => v.source !== 'app').map((v) => v.key)
  const told = { pending: names.length ? [pend('Variables', names.join(', '))] : [], ...(names.length && { line: 'variables' }) }
  if (!known || !now) return { note: newText('Variables', known, now), ...told }
  const rule = (kind: 'secret' | 'empty') => (known.facts.rules[kind] ? undefined : now.facts.rules[kind])
  const notes = [...changed.flatMap((c) => c.notes), ...removed.map((v) => `${v.key} was removed: it is not set any more.`), rule('secret'), rule('empty')]
  return { note: notes.filter(Boolean).join('\n'), ...told }
}

const skills: Rule<SectionFacts['skills']> = (known, now) => {
  const before = known?.facts.skills ?? []
  const after = now?.facts.skills ?? []
  const added = after.filter((s) => !before.some((b) => b.invoke === s.invoke))
  const removed = before.filter((b) => !after.some((s) => s.invoke === b.invoke))
  const changed = after.flatMap((s) => {
    const was = before.find((b) => b.invoke === s.invoke)
    // A built-in skill changes with an update of Renshi only: wording, not something the user changed.
    if (!was || (isBuiltinSkill(was.id) && isBuiltinSkill(s.id))) return []
    const described = was.description !== s.description
    return described || was.content !== s.content ? [{ ...s, described }] : []
  })
  const all = [...added, ...changed, ...removed]
  // The agents that cannot load skills themselves read them at the paths their briefing lists.
  const listed = !!now?.text
  const moved = listed && !!known && known.facts.dir !== now.facts.dir
  if (!all.length && !moved) return undefined
  const list = listed && (moved || added.length > 0 || removed.length > 0 || changed.some((s) => s.described))
  const notes = [
    list && newText('Project skills', known, now),
    ...(list ? [] : added.map((s) => `The skill ${s.invoke} was added: ${oneLine(s.description)}`)),
    ...changed.map((s) =>
      listed
        ? known && `The skill ${s.invoke} was changed: read its SKILL.md again before you follow it.`
        : `The skill ${s.invoke} was changed: load it again before you follow it.${s.described ? ` Its description is now: ${oneLine(s.description)}` : ''}`
    ),
    ...(list ? [] : removed.map((s) => `The skill ${s.invoke} was removed: it is not available any more.`))
  ]
  return { note: notes.filter(Boolean).join('\n'), ...(all.length ? { pending: [pend('Skills', [...new Set(all.map((s) => s.name))].join(', '))], line: 'skills' } : { pending: [] }) }
}

/** Its file moves with a branch only: nothing for the Context tab to list. */
const context: Rule<SectionFacts['context']> = (known, now) =>
  now && known?.facts.file !== now.facts.file ? { note: newText(TITLES.context.title, known, now), pending: [] } : undefined

/** Each section's heading, and its name in the Context tab's list where that is another. */
const TITLES: Record<keyof SectionFacts, { title: string; label?: string }> = {
  browsers: { title: 'Browser', label: 'Browsers' },
  tools: { title: 'Other tools', label: 'Tools' },
  user: { title: 'The user', label: 'Your name' },
  workspace: { title: 'Workspace' },
  environment: { title: 'Environment' },
  tests: { title: 'Automated tests', label: 'Playwright config' },
  signIns: { title: 'HTTP sign-in' },
  chats: { title: 'Other chats in this session', label: 'Other chats' },
  variables: { title: 'Variables' },
  context: { title: 'Session context' },
  skills: { title: 'Project skills', label: 'Skills' },
  appRepository: { title: 'Application source', label: 'App repository' },
  instructions: { title: 'Project instructions' }
}

const RULES: { [K in keyof SectionFacts]: Rule<SectionFacts[K]> } = {
  browsers: whole('Browser', 'Browsers', 'browsers'),
  tools,
  user,
  workspace,
  environment,
  tests: whole('Automated tests', 'Playwright config', 'Playwright config', (f) => f.config),
  signIns: whole('HTTP sign-in', 'HTTP sign-in', 'HTTP sign-in', (f) => f.signIns.map((s) => s.place).join(', ')),
  chats,
  variables,
  context,
  skills,
  appRepository: whole('Application source', 'App repository', 'app repository', (f) => f.path),
  instructions: whole('Project instructions', 'Project instructions', 'project instructions')
}
