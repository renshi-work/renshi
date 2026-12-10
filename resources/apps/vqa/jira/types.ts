/** What the app's parts share: Jira's things as the app uses them, whatever each company's Jira calls them. */

/** Jira's status category: new, indeterminate, done. */
export type Tone = 'todo' | 'doing' | 'done'
export interface Status {
  id: string
  name: string
  tone: Tone
}
export interface Person {
  /** Atlassian account id. */
  id: string
  name: string
}
/** A Jira project: Atlassian now calls it a space, and so does the app. */
export interface Space {
  id: string
  key: string
  name: string
}
export interface TicketType {
  /** The company's own word. */
  name: string
  kind: 'bug' | 'story' | 'task' | 'epic' | 'subtask' | 'other'
}
export interface Sprint {
  id: number
  name: string
  state: 'active' | 'future' | 'closed'
  start?: string
  end?: string
  /** The key of the space whose board it is on. */
  space: string
  boardId: number
}

export interface Ticket {
  id: string
  key: string
  space: string
  title: string
  type: TicketType
  status: Status
  assignee: Person | null
  reporter: Person | null
  /** Its epic, or the ticket it is a sub-task of. */
  parent?: { key: string; title: string }
  sprintIds: number[]
  points?: number
  created: string
  updated: string
  /** A search's matching line, when it is not the title's. */
  match?: string
}

// ---- filters and views ----

export type Facet = 'space' | 'status' | 'type' | 'assignee' | 'reporter' | 'sprint' | 'epic' | 'label'
/**
 * Values by facet: space = key; status, type and label = name; assignee and reporter = account id, 'me' or 'none';
 * sprint = id, 'active' or 'none'; epic = key. An absent or empty facet filters nothing.
 */
export type Filters = Partial<Record<Facet, string[]>>
export interface Choice {
  value: string
  label: string
  /** Quiet text at the end of the row ("6 days left", a space's name). */
  hint?: string
  tone?: Tone
}

/** What a list shows. `sprint`: active sprints' tickets on their boards; `backlog`: ranked; `all`: a search; `filter`: one saved in Jira. */
export type Base = 'sprint' | 'backlog' | 'all' | 'filter'
export interface Query {
  base: Base
  text: string
  filters: Filters
  /** base `filter`: the Jira filter's id. */
  jiraFilter?: string
}
/** A tab of the app. The three default ones have the ids `sprint`, `backlog` and `all`, and cannot be deleted. */
export interface View extends Query {
  id: string
  name: string
  layout: 'columns' | 'list'
  /** Tells of tickets that enter it. */
  notify: boolean
  position: number
}

// ---- lists ----

export interface Column {
  name: string
  statusIds: string[]
  done: boolean
}
export interface SprintLoad {
  /** The active sprints of the spaces on screen (all of them, whatever the sprint filter keeps). */
  sprints: Sprint[]
  /** Tickets per tone in each sprint, filters aside (by sprint id). */
  progress: Record<number, Record<Tone, number>>
  /** The boards' own columns, those of the same name shown as one. */
  columns: Column[]
  tickets: Ticket[]
  /** None of the boards has sprints: the tab reads "Active work". */
  kanban: boolean
}
/** A section of the backlog: a running sprint, a coming one, or the rest. */
export interface BacklogGroup {
  id: string
  space: string
  /** Absent: the rest of the backlog. */
  sprint?: Sprint
  tickets: Ticket[]
  /** How many there are in all, when Jira says. */
  total?: number
  /** More to load with `backlogMore`. */
  next?: string
}
/** What the user may do with a space's sprints. */
export interface Planning {
  /** Its boards' running sprints, then the coming ones. None: the space works without sprints. */
  sprints: Sprint[]
  /** Jira's "Schedule issues" permission: moving tickets between sprints, ranking them. */
  canPlan: boolean
  /** Its board orders tickets by rank, so a ticket can go between two others. */
  ranked: boolean
}
/** Where a ticket goes among the others of its sprint or backlog. */
export type Rank = { before: string } | { after: string } | 'top' | 'bottom'
export interface Page {
  tickets: Ticket[]
  next?: string
}

// ---- one ticket ----

/** A node of Atlassian's document format (ADF). */
export interface Adf {
  type: string
  text?: string
  attrs?: Record<string, any>
  marks?: { type: string; attrs?: Record<string, any> }[]
  content?: Adf[]
}
export interface Attachment {
  id: string
  name: string
  mime: string
  size: number
  /** Authenticated addresses: shown through `fetchDataUrl`. */
  url: string
  thumbnail?: string
}
export type Activity =
  | { kind: 'comment'; id: string; who: Person | null; at: string; body: Adf }
  | { kind: 'change'; id: string; who: Person | null; at: string; field: string; from?: string; to?: string }
/** A field that holds a value, under the company's own label. `standard`: one of Jira's own, not one the company added. */
export interface FieldValue {
  id: string
  name: string
  value: string
  standard: boolean
  /** A field that names one person. */
  person?: Person
  /** Values that read as chips (components). */
  chips?: string[]
}
export interface TicketDetail extends Ticket {
  url: string
  description: Adf | null
  /** What to check first: a story's acceptance criteria, a bug's steps. `from` = where it was found, in the company's words. */
  brief?: { kind: 'criteria' | 'steps'; from: string; body: Adf }
  priority?: string
  labels: string[]
  /** Other fields that hold a value. */
  fields: FieldValue[]
  /** Names of the fields that are empty. */
  empty: string[]
  attachments: Attachment[]
  subtasks: { key: string; title: string; status: Status }[]
  links: { label: string; key: string; title: string; status: Status }[]
  /** The latest comments and changes, oldest first. */
  activity: Activity[]
  /** There are older ones than those: `comments` and `history` give them. */
  older: { comments: boolean; changes: boolean }
}

/** A status change the workflow allows this person, from where the ticket is. */
export interface Move {
  id: string
  name: string
  to: Status
  /** What Jira asks for it (required fields without a default). */
  fields: MoveField[]
}
export interface MoveField {
  key: string
  name: string
  /** `unsupported`: the app cannot draw it, so the move is made in Jira. */
  input: 'text' | 'paragraph' | 'number' | 'date' | 'choice' | 'choices' | 'person' | 'unsupported'
  choices?: Choice[]
}

/** Anything that went wrong with Jira. `message` is the plain sentence, `said` Jira's own words. */
export class JiraError extends Error {
  constructor(
    readonly kind: 'auth' | 'missing' | 'offline' | 'refused' | 'busy' | 'other',
    message: string,
    readonly said: string[] = []
  ) {
    super(message)
  }
}

/**
 * `jira` of ./data, for the pages. Every call throws a JiraError. `spaces` everywhere = the spaces picked on the settings
 * page (keys): what a query without a space filter covers.
 */
export interface JiraData {
  me(): Promise<Person & { site: string }>
  spaces(): Promise<Space[]>
  /** Keys of the spaces with the user's recent work: ticked the first time. */
  recentSpaces(): Promise<string[]>
  choices(facet: Facet, query: Query, spaces: string[]): Promise<Choice[]>
  sprint(query: Query, spaces: string[]): Promise<SprintLoad>
  backlog(query: Query, spaces: string[]): Promise<BacklogGroup[]>
  backlogMore(group: BacklogGroup, query: Query): Promise<Page>
  /** Bases `all` and `filter`. */
  search(query: Query, spaces: string[], next?: string): Promise<Page>
  count(view: View, spaces: string[]): Promise<number | undefined>
  byKeys(keys: string[]): Promise<Ticket[]>
  ticket(key: string): Promise<TicketDetail>
  moves(key: string): Promise<Move[]>
  move(key: string, move: Move, values: Record<string, string | string[]>): Promise<void>
  assign(key: string, accountId: string | null): Promise<void>
  comment(key: string, text: string): Promise<void>
  /** Every change of the ticket (the ticket gives the latest only). */
  history(key: string): Promise<Activity[]>
  /** Its comments after the first `skip`, newest first. */
  comments(key: string, skip: number): Promise<{ comments: Activity[]; more: boolean }>
  /** The comment each of these answers, for those written as replies in Renshi: comment id → the thread's first comment. */
  threads(commentIds: string[]): Promise<Record<string, string>>
  /** Posts a reply (`body` names and quotes what it answers) into the thread of the comment `thread`; returns its id. */
  reply(key: string, body: Adf, thread: string): Promise<string>
  editComment(key: string, id: string, body: Adf): Promise<void>
  deleteComment(key: string, id: string): Promise<void>
  people(key: string, text: string): Promise<Person[]>
  /** Filters starred in Jira. */
  jiraFilters(): Promise<{ id: string; name: string }[]>

  // ---- sprints and rank (lists) ----
  planning(space: string): Promise<Planning>
  /** Into a running or coming sprint of its space, or its backlog (`null`), at `rank` when given. */
  toSprint(key: string, space: string, sprint: number | null, rank?: Rank): Promise<void>
  /** Its place among the others of its sprint or backlog. */
  rank(key: string, space: string, sprint: number | null, rank: Rank): Promise<void>
}
