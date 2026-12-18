/** What the app's parts share: Azure Boards' things as the app uses them, whatever each process calls them. */

/** Azure DevOps' state categories. Removed items are left out of the lists. */
export type Category = 'Proposed' | 'InProgress' | 'Resolved' | 'Completed' | 'Removed'
/** How a state reads: not started, under way, done. */
export type Tone = 'todo' | 'doing' | 'done'
export interface State {
  name: string
  category: Category
}
export const toneOf = (category: Category): Tone => (category === 'Proposed' ? 'todo' : category === 'InProgress' || category === 'Resolved' ? 'doing' : 'done')
export const isDone = (state: State) => toneOf(state.category) === 'done'

export interface Person {
  /** Azure DevOps' id of the identity. */
  id: string
  name: string
  /** Its unique name (an email, mostly): what WIQL and the fields take. */
  unique: string
}
export interface Project {
  id: string
  name: string
}
export interface Team {
  id: string
  name: string
}
/** A project the lists cover, and the team whose sprints and backlog they show. */
export interface Scope {
  project: string
  team: string
}

export interface ItemType {
  /** The process' own word ("User Story", "Product Backlog Item"). */
  name: string
  kind: 'bug' | 'story' | 'feature' | 'epic' | 'task' | 'issue' | 'test' | 'other'
}
/** A work item type of a project, with its states in the process' order. */
export interface TypeInfo extends ItemType {
  states: State[]
  /** The states each state may move to, by its name ('' for a new work item's), when Azure DevOps says. */
  transitions?: Record<string, string[]>
  disabled: boolean
  /** In Azure DevOps' hidden category (code reviews, feedback, test plans and suites): no board column of its own. */
  hidden: boolean
}
export interface Sprint {
  id: string
  name: string
  /** As `System.IterationPath` says it. */
  path: string
  start?: string
  end?: string
  timeFrame: 'past' | 'current' | 'future'
  project: string
  team: string
}

export interface WorkItem {
  id: number
  rev: number
  project: string
  title: string
  type: ItemType
  state: State
  assignee: Person | null
  createdBy: Person | null
  area: string
  iteration: string
  tags: string[]
  parent?: number
  /** Story points, effort or size: the process' effort field. */
  effort?: number
  priority?: number
  /** Its place in the team's backlog and on Azure DevOps' boards (the process' order field), lowest first. */
  rank?: number
  /** A bug's: '2 - High' and the like. */
  severity?: string
  created: string
  changed: string
}

// ---- filters and views ----

export type Facet = 'project' | 'type' | 'state' | 'parent' | 'assignee' | 'area' | 'iteration' | 'tag' | 'creator'
/**
 * Values by facet: project, type, state and tag = name (state also `@open`, what nobody finished); parent = a work
 * item's id (what lists its children, theirs, and so on down, not itself); area and iteration = path (iteration also
 * `@current`); assignee and creator = unique name, `me`, or (assignee) `none`. An absent or empty facet filters nothing.
 */
export type Filters = Partial<Record<Facet, string[]>>

/** A project's two classification trees: what a work item's area or iteration is picked from. */
export type PathKind = 'area' | 'iteration'
export const PATH_KINDS: Record<PathKind, { name: string; ref: 'System.AreaPath' | 'System.IterationPath'; tree: 'Areas' | 'Iterations' }> = {
  area: { name: 'Area', ref: 'System.AreaPath', tree: 'Areas' },
  iteration: { name: 'Iteration', ref: 'System.IterationPath', tree: 'Iterations' }
}
export interface Choice {
  value: string
  label: string
  /** Assigned to, Created by: the person. */
  person?: Person
  /** Quiet text at the end of the row ("6 days left", a project's name). */
  hint?: string
  tone?: Tone
  /** A work item's (parent): its type's mark. */
  type?: ItemType
  /** In a tree (areas): how deep. The row indents and reads by its last part; its value is the whole path, whose parents show under it while searching. */
  depth?: number
}
/** What a long list is asked: the words typed in its search, and whether to load every one. */
export interface ChoiceAsk {
  text?: string
  all?: boolean
}
/** Some of a long list (people, tags), unless `complete`; `total` when it is known how many there are. */
export interface Found<T> {
  items: T[]
  complete: boolean
  total?: number
}

/** What a list shows: work items by its filters, the team's backlog (in the team's order), or a query saved in Azure DevOps. */
export type Base = 'all' | 'backlog' | 'query'
export interface Query {
  base: Base
  text: string
  filters: Filters
  /** base `query`: the saved query's id, and its project. */
  adoQuery?: { id: string; project: string }
}
/** What a list's sections are, or a board's lanes (its columns being the states): `none`, one list, no lanes. */
export type Grouping = 'state' | 'parent' | 'type' | 'assignee' | 'none'
/** What a list's rows show: its priority before the type, then after the title its severity, the sessions on it, its tags, state, assignee, last change or effort. */
export type Column = 'priority' | 'severity' | 'sessions' | 'tags' | 'state' | 'assignee' | 'changed' | 'effort'
/** A board's column: a state, by name. */
export type StateColumn = `state:${string}`
/** What a board's cards show besides their type, id and title. */
export type CardField = 'priority' | 'severity' | 'effort' | 'assignee' | 'tags' | 'state' | 'sessions' | 'changed'
/**
 * What a card edits of its work item, by its type: the values its priority and severity may take (empty: Azure DevOps'
 * usual ones), its effort field (story points, effort or size). Each absent when the type has no such field.
 */
export interface CardEdits {
  priority?: string[]
  severity?: string[]
  effort?: { ref: string; name: string }
}
export const PRIORITY = 'Microsoft.VSTS.Common.Priority'
export const SEVERITY = 'Microsoft.VSTS.Common.Severity'
/** A card's field as `View.hidden` names it. */
export type HiddenCard = `card:${CardField}`
/** What orders the cards of a board's column: Azure DevOps' board order, a date, a field. */
export type SortBy = 'rank' | 'changed' | 'created' | 'priority' | 'severity' | 'effort' | 'title' | 'id'
export interface Sort {
  by: SortBy
  /** Highest, latest or last first. */
  desc: boolean
}
/** A board's order until the user picks one: the latest change first, as the lists are read. */
export const DEFAULT_SORT: Sort = { by: 'changed', desc: true }

/** A tab of the app: the user's, every one (the first launch makes one, Assigned to me). Its name is its path: no two share one. */
export interface View extends Query {
  id: string
  name: string
  layout: 'columns' | 'list'
  group: Grouping
  /** A list's rows under their parents, at any depth, in whatever group (a board's lanes and the backlog: never). */
  hierarchy: boolean
  /** What it leaves out (so one added later shows): its list's columns, its board's states and its cards' fields. */
  hidden: (Column | StateColumn | HiddenCard)[]
  /** Its board's order within each column. */
  sort: Sort
  /** Tells of work items that enter it. */
  notify: boolean
  position: number
}

// ---- lists ----

/** A section of the backlog: the current sprint, a coming one, or the rest. */
export interface BacklogGroup {
  id: string
  project: string
  team: string
  /** Absent: the rest of the backlog. */
  sprint?: Sprint
  items: WorkItem[]
  total: number
  /** Ids still to load, with `more`. */
  next?: string
}
/** What a team plans in: its current and coming sprints, and the backlog's own iteration. */
export interface Planning {
  project: string
  team: string
  sprints: Sprint[]
  backlog: string
  /** The team's area and iteration for a new work item. */
  area: string
  iteration: string
}
/** Where a work item goes among the others of its sprint or backlog. */
export type Rank = { before: number } | { after: number } | 'top' | 'bottom'
export interface Page {
  items: WorkItem[]
  /** The ids found and not loaded yet. */
  next?: string
}
export interface SavedQuery {
  id: string
  name: string
  project: string
  /** Its top folder: My Queries, Shared Queries. */
  folder: string
  /** The folders it is in under that one, `/` between them: what tells apart queries of the same name. */
  place?: string
}

// ---- one work item ----

export interface Attachment {
  id: string
  name: string
  size?: number
  /** Authenticated address: shown through `fetchDataUrl`. */
  url: string
}
export interface ItemRef {
  id: number
  title?: string
  /** The work item itself, when the user may see it. */
  item?: WorkItem
}
export interface DevLink {
  kind: 'pr' | 'commit' | 'branch' | 'build' | 'other'
  /** As Azure DevOps names the link. */
  label: string
  /** vstfs address: `development` reads what it points at. */
  artifact: string
  /** Its page in Azure DevOps, when the app can tell. */
  url?: string
  name: string
}
export interface DevStatus {
  title?: string
  status?: 'active' | 'completed' | 'abandoned' | 'draft'
}
/** A value written to a field. */
export type FieldInput = string | number | boolean | null
/** How the item page edits a field: `readOnly` for those Azure DevOps sets itself. */
export type FieldKind = 'text' | 'longText' | 'integer' | 'number' | 'date' | 'boolean' | 'person' | 'readOnly'
export interface FieldValue {
  ref: string
  name: string
  /** As it reads. */
  value: string
  person?: Person
  kind: FieldKind
  /** As Azure DevOps holds it, what its editor starts from: a number, `true`, a date's ISO time, a person's unique name. */
  raw: string
}
/**
 * A rich text field: HTML, or Markdown where Azure DevOps' Markdown editor wrote it (`markdown.ts`), as the item page's
 * editor reads it: mentions as `@Name`, and who each name is.
 */
export type RichText = { html: string } | { markdown: MarkdownSource }
export interface MarkdownSource {
  text: string
  /** [name as written, identity id]. */
  mentions: [string, string][]
}
/** A rich text field of the item page, empty or not. */
export interface TextField {
  ref: string
  name: string
  text?: RichText
  /** What it is written in: Markdown once Azure DevOps' Markdown editor wrote it. */
  format: 'html' | 'markdown'
}
export interface ItemDetail extends WorkItem {
  url: string
  /** Its rich text fields, in the page's order: those that hold something, and those its type is about (a bug's repro steps). */
  texts: TextField[]
  /** The values its type's picklists may take (priority, severity, …), by reference name, in the process' order. */
  allowed: Record<string, string[]>
  /** The process' effort field (story points, effort, size), when its type has it. */
  effortField?: { ref: string; name: string }
  /** Other fields that hold a value, under the process' labels. */
  fields: FieldValue[]
  parentRef?: ItemRef
  children: ItemRef[]
  related: (ItemRef & { label: string })[]
  dev: DevLink[]
  attachments: Attachment[]
  comments: number
}
export interface Comment {
  id: number
  who: Person | null
  at: string
  edited?: string
  /** HTML (a Markdown comment as Azure DevOps draws it). */
  html: string
}
export interface Change {
  id: number
  who: Person | null
  at: string
  field: string
  from?: string
  to?: string
  /** When `from` and `to` are people's: who they are. */
  persons?: { from: Person | null; to: Person | null }
}

// ---- the search (the toolbar's lens) ----

/** A passage found: the words Azure DevOps' search matched are `hit`. */
export type Snippet = { text: string; hit?: boolean }[]
export interface FoundItem {
  item: WorkItem
  /** Where else than its title the words are: the field's name, and the passage. */
  match?: { field: string; snippet: Snippet }
}
export interface FoundItems {
  items: FoundItem[]
  /** How many there are in all. */
  total: number
  /** The types of every one found, with how many of each. */
  types: { name: string; count: number }[]
  /** Where the next page starts, when there is one. */
  next?: number
  /** Azure DevOps' search could not answer: titles and descriptions were searched instead. */
  plain?: boolean
}
export interface PullRequest {
  id: number
  title: string
  project: string
  repo: string
  status: 'active' | 'draft' | 'completed' | 'abandoned'
  author: Person | null
  /** Its branch and the one it merges into, without `refs/heads/`. */
  branch: string
  target: string
  created: string
  /** Its page in Azure DevOps. */
  url: string
}
export interface WikiPage {
  title: string
  /** The pages it is under, `/` between them. */
  folders: string
  wiki: string
  project: string
  url: string
  snippet?: Snippet
}

/** Anything that went wrong with Azure DevOps. `message` is the plain sentence, `said` Azure DevOps' own words. */
export class AdoError extends Error {
  constructor(
    readonly kind: 'auth' | 'missing' | 'offline' | 'refused' | 'busy' | 'other',
    message: string,
    readonly said: string[] = []
  ) {
    super(message)
  }
}

/**
 * `ado` of ./data, for the pages. Every call throws an AdoError. `scope` everywhere = the projects and teams picked on the
 * settings page: what a query without a project filter covers.
 */
export interface AdoData {
  me(): Promise<Person & { org: string }>
  projects(): Promise<Project[]>
  teams(project: string): Promise<Team[]>
  defaultTeam(project: string): Promise<string>
  /** Projects with the user's recent work: picked the first time. */
  recentProjects(): Promise<string[]>
  types(project: string): Promise<TypeInfo[]>
  /** People, tags and parents: the first ones, or (`ask.all`) every one, or every one matching `ask.text`. The other filters: all of them. */
  choices(facet: Facet, query: Query, scope: Scope[], ask?: ChoiceAsk): Promise<Found<Choice>>
  backlog(query: Query, scope: Scope[]): Promise<BacklogGroup[]>
  backlogMore(group: BacklogGroup): Promise<Page>
  /** Bases `all` and `query`. */
  search(query: Query, scope: Scope[], next?: string): Promise<Page>
  count(view: View, scope: Scope[]): Promise<number | undefined>
  byIds(ids: number[]): Promise<WorkItem[]>
  item(id: number): Promise<ItemDetail>
  /** The states its type may take, in the process' order. */
  states(item: WorkItem): Promise<State[]>
  /** The states the process lets it move to from its own; undefined when Azure DevOps does not say. */
  movesFrom(item: WorkItem): Promise<string[] | undefined>
  /** A board's columns: the states of the types it may show (the Type filter's, else every type but the hidden ones), each name once, by category. */
  boardStates(query: Query, scope: Scope[]): Promise<State[]>
  setState(item: WorkItem, state: string): Promise<void>
  assign(item: WorkItem, person: Person | null): Promise<void>
  setTags(item: WorkItem, tags: string[]): Promise<void>
  /** What a board's card may edit of it: its type's priority, severity and effort fields. */
  cardEdits(item: WorkItem): Promise<CardEdits>
  /** Sets fields, by reference name; null empties one. `markdown`: the rich text fields written in Markdown. */
  update(item: WorkItem, values: Record<string, FieldInput>, markdown?: string[]): Promise<void>
  /** Under another parent, or none. */
  setParent(item: WorkItem, parent: number | null): Promise<void>
  /** A project's areas or iterations, as `System.AreaPath` and `System.IterationPath` say them, as a tree. */
  paths(project: string, kind: 'area' | 'iteration'): Promise<Choice[]>
  /** Its latest comments, then older ones with `next`. Newest first. */
  comments(item: WorkItem, next?: string): Promise<{ comments: Comment[]; next?: string }>
  /** HTML, as the comment box's editor wrote it (its mentions from `mention`). */
  comment(item: WorkItem, html: string): Promise<void>
  /** Someone as a mention in a comment's HTML: a link Azure DevOps tells them of, by their id in the organization. */
  mention(person: Person, name: string): Promise<string>
  history(item: WorkItem): Promise<Change[]>
  /**
   * A project's people, to assign or mention: the first members of its teams (those picked in `scope`, else its default
   * team), or (`ask.all`) every member of its teams, or every one of the organization matching `ask.text`.
   */
  people(project: string, scope: Scope[], ask?: ChoiceAsk): Promise<Found<Person>>
  /** The tags used in a project: the first ones, or (`ask.all`) every one, or every one containing `ask.text`. */
  tags(project: string, ask?: ChoiceAsk): Promise<Found<string>>
  development(links: DevLink[]): Promise<Record<string, DevStatus>>
  /** The first ones, or (`ask.all`) every one, or every one whose name has `ask.text`. */
  savedQueries(scope: Scope[], ask?: ChoiceAsk): Promise<Found<SavedQuery>>
  planning(scope: Scope): Promise<Planning>
  /** Into a sprint, or the team's backlog (`null`). */
  toSprint(item: WorkItem, planning: Planning, sprint: Sprint | null): Promise<void>
  /** Between two others in the team's order. */
  rank(item: WorkItem, scope: Scope, between: { previous?: number; next?: number }): Promise<void>
  create(project: string, type: string, title: string, fields: { area?: string; iteration?: string; repro?: string; assignee?: Person }): Promise<number>
  /** The lens: work items with the words in any field, `types` narrowing them, from `skip` (toolbar-search-queries.ts). */
  findItems(text: string, scope: Scope[], types?: string[], skip?: number): Promise<FoundItems>
  findPullRequests(text: string, scope: Scope[]): Promise<PullRequest[]>
  findWikiPages(text: string, scope: Scope[]): Promise<WikiPage[]>
}
