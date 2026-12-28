/**
 * What the app's parts share: Odoo's Project module as the app uses it, the same for Odoo 17, 18 and 19 (the data
 * layer hides their differences). Ids are Odoo's own numbers.
 */

// ---- who and where ----

/** Which external API the Odoo speaks: JSON-2 (19 and later, the key alone) or JSON-RPC (18 and earlier). */
export type Generation = 'json2' | 'jsonrpc'

/** A record named by Odoo: a project, a stage, a company, a milestone. */
export interface Ref {
  id: number
  name: string
}

/** An Odoo user: who a task is assigned to. `partnerId` is their contact (what chatter, followers and mentions name). */
export interface User {
  id: number
  name: string
  partnerId: number
}

/**
 * A contact (`res.partner`): a comment's author, a follower, someone mentioned. `external`: no internal user of this
 * Odoo (a customer, a portal user): drawn with a hollow picture, their `company` named.
 */
export interface Partner {
  id: number
  name: string
  external: boolean
  company?: string
  /** Their internal user, when they have one. */
  userId?: number
}

/** The person the key belongs to, and the Odoo it opens. */
export interface Me extends User {
  /** The Odoo's address (an origin, `https://acme.odoo.com`). */
  site: string
  /** "17.0", "18.0", "saas~18.3", "19.0". */
  version: string
  /** 17, 18, 19. */
  major: number
  generation: Generation
  /** Every company the user belongs to: all of them are read, always. Company is a filter only when there are several. */
  companies: Ref[]
  /** Odoo's preference "Handle by: Odoo" (`notification_type = 'inbox'`): read is kept in step with Odoo's inbox. */
  inbox: boolean
}

// ---- projects and stages ----

export interface Project extends Ref {
  customer: Ref | null
  /** Null when it belongs to no company. */
  company: Ref | null
  /** Starred by the user in Odoo. */
  favorite: boolean
  /** Its stages, in Odoo's order. */
  stageIds: number[]
  /** Milestones are turned on for it. */
  milestones: boolean
  /** Time is tracked on it (and Odoo's Timesheets app is installed). */
  timesheets: boolean
}

/** A project's stage (a board's column). One stage may belong to several projects. */
export interface Stage extends Ref {
  sequence: number
  /** Folded in Odoo (Done, usually): its column starts folded. */
  folded: boolean
  projectIds: number[]
}

/** One of the user's own stages (Inbox, Today, This week…): My tasks' columns. Nobody else sees them. */
export interface PersonalStage extends Ref {
  sequence: number
  folded: boolean
}

/**
 * Odoo 17+'s state of a task, the round mark in front of it. Odoo's values: `01_in_progress`, `02_changes_requested`,
 * `03_approved`, `04_waiting_normal`, `1_done`, `1_canceled`. `waiting` is set by Odoo (a task it depends on is open):
 * never offered as a change.
 */
export type State = 'in_progress' | 'changes_requested' | 'approved' | 'waiting' | 'done' | 'canceled'

export const STATES: Record<State, string> = {
  in_progress: 'In progress',
  changes_requested: 'Changes requested',
  approved: 'Approved',
  waiting: 'Waiting',
  done: 'Done',
  canceled: 'Cancelled'
}
/** The states a person may set, in Change state's order. */
export const SETTABLE_STATES: State[] = ['in_progress', 'changes_requested', 'approved', 'done', 'canceled']
/** Closed: done or cancelled. */
export const isClosed = (state: State) => state === 'done' || state === 'canceled'

/**
 * A priority as this Odoo has them: 17 and 18 have two (0 Normal, 1 High: a star), 19 has four (0 Low, 1 Medium,
 * 2 High, 3 Urgent). `OdooData.priorities()` lists them; a task's `priority` is the value.
 */
export interface Priority {
  value: number
  label: string
}

export interface Tag extends Ref {
  /** Odoo's colour index, 0 to 11 (0 = none). */
  color: number
}

export interface Milestone extends Ref {
  /** 'YYYY-MM-DD'. */
  deadline?: string
  reached: boolean
  project: Ref
  tasks: number
  doneTasks: number
}

// ---- tasks ----

/** A task as lists, boards and cards show it. */
export interface Task {
  /** Odoo's id: also its number (#4812). */
  id: number
  title: string
  project: Ref | null
  stage: Ref | null
  state: State
  priority: number
  assignees: User[]
  /**
   * The deadline: 'YYYY-MM-DD' where Odoo keeps a date (17), an ISO date and time in UTC where it keeps both (18+).
   * date-fns' `parseISO` reads both; `deadlineDay` gives the local day.
   */
  deadline?: string
  tags: Tag[]
  milestone: Ref | null
  customer: Ref | null
  /** The task it is a sub-task of. */
  parent: Ref | null
  subtasks: number
  company: Ref | null
  /** The user's own stage for it: only on tasks assigned to the user. */
  personalStage: Ref | null
  /** When it last changed, ISO. */
  updated: string
}

/** A task another one waits for, or a sub-task: as the task page lists them. */
export interface TaskLine {
  id: number
  title: string
  state: State
  stage: Ref | null
  assignees: User[]
}

/** Odoo's planned activities on a task. They are called To-dos in Renshi, so "Activity" keeps one meaning. */
export interface Todo {
  id: number
  /** The activity type's name ("To-Do", "Call", "Meeting"). */
  type: string
  summary?: string
  /** HTML. */
  note?: string
  /** 'YYYY-MM-DD'. */
  due: string
  /** Odoo's: by `due` and today. */
  when: 'overdue' | 'today' | 'planned'
  user: User | null
  /** Planned for the user: they may mark it done here. */
  mine: boolean
}

/** A line of time spent (`account.analytic.line`). */
export interface TimeLine {
  id: number
  /** 'YYYY-MM-DD'. */
  date: string
  hours: number
  description: string
  who: Ref | null
}

/** Hours on a task. Absent (`TaskDetail.time` null) when its project tracks no time or Timesheets is not installed. */
export interface TimeSummary {
  /** 0 = no budget. */
  allocated: number
  spent: number
  /** Hours spent on its sub-tasks, part of `spent`. */
  subtasks: number
  lines: TimeLine[]
}

// ---- Activity: Odoo's chatter ----

/** What a comment was: an internal note, a message emailed to the followers, or an email received. */
export type CommentKind = 'note' | 'message' | 'email'

export interface Attachment {
  id: number
  name: string
  mime: string
}

/** A field changed, in plain words: "Stage: Development → Review". */
export interface Change {
  /** Odoo's field name: `stage_id`, `state`, `user_ids`, `date_deadline`, `milestone_id`… */
  field: string
  /** Odoo's label for it, in the user's language. */
  label: string
  from?: string
  to?: string
}

export type ActivityItem =
  | {
      kind: 'comment'
      id: number
      who: Partner | null
      at: string
      as: CommentKind
      /** HTML, as Odoo keeps it: sanitise before showing. */
      body: string
      /** The partners it names (mentions, or recipients Odoo noted). */
      partners: number[]
      attachments: Attachment[]
    }
  | {
      kind: 'history'
      id: number
      who: Partner | null
      at: string
      changes: Change[]
      /** One line in plain words: "Lena Fischer moved this from Development to Review". */
      text: string
    }
  | {
      kind: 'todo-done'
      id: number
      who: Partner | null
      at: string
      /** "Lena Fischer marked the to-do Call Ana as done". */
      text: string
      /** The feedback written then, HTML. */
      body?: string
    }

/** Everything on one task: what its page shows. */
export interface TaskDetail extends Task {
  /** Open in Odoo. */
  url: string
  /** Odoo opens a comment itself (`/mail/message/<id>`, 18 on); on 17 a comment's link is its task's. */
  commentLinks: boolean
  /** HTML (Odoo's rich text), sanitise before showing. Null when empty. */
  description: string | null
  subtaskLines: TaskLine[]
  /** Open tasks it depends on: "Waiting for". */
  waitingFor: TaskLine[]
  todos: Todo[]
  time: TimeSummary | null
  followers: Partner[]
  /** The user follows it. */
  following: boolean
  /** The latest chatter, newest first. `olderActivity`: `activity(id, offset)` gives more. */
  activity: ActivityItem[]
  olderActivity: boolean
}

// ---- filters and views ----

export type Facet = 'project' | 'stage' | 'state' | 'assignee' | 'customer' | 'tag' | 'milestone' | 'deadline' | 'company'

/** Deadline's values, also the buckets of the Deadlines view. */
export type DeadlineBucket = 'overdue' | 'today' | 'week' | 'next-week' | 'later' | 'none'

/**
 * Values by facet, as text: project, customer, tag, milestone and company = id; stage = a stage's NAME (columns of the
 * same name are one); state = a `State`; assignee = a user id, `me` or `none`; milestone may be `none`; deadline = a
 * `DeadlineBucket`. An absent or empty facet filters nothing.
 */
export type Filters = Partial<Record<Facet, string[]>>

export interface Choice {
  value: string
  label: string
  /** Quiet text at the end of the row (a project's customer, a milestone's project). */
  hint?: string
  /** A state's mark, a tag's colour. */
  state?: State
  color?: number
}

/**
 * What a tab lists. `mine`: open tasks assigned to the user; `board`: one project's (or several projects') open tasks by
 * stage, folded stages' too; `deadlines`: everyone's open tasks with a deadline, in buckets, with milestones; `all`:
 * every task, closed ones too, the newest first.
 */
export type Base = 'mine' | 'board' | 'deadlines' | 'all'
/** How a list is grouped. */
export type Group = 'none' | 'project' | 'stage' | 'state' | 'deadline'

export interface Query {
  base: Base
  /** Words searched in the title and description; `#4812` is a task's number (`taskNumber`). */
  text: string
  filters: Filters
}

/** A tab of the app. The four default ones have the ids `mine`, `board`, `deadlines` and `all`, and cannot be deleted. */
export interface View extends Query {
  id: string
  name: string
  layout: 'list' | 'columns'
  group: Group
  /** Tells of tasks that enter it ("Notify me of new tasks"). */
  notify: boolean
  position: number
}

// ---- lists ----

export interface Page {
  tasks: Task[]
  /** How many in all. */
  total: number
  /** The offset of the next page; absent at the end. */
  next?: number
}

/** A board's column: stages of the same name are one, across the projects on screen. */
export interface Column {
  name: string
  stageIds: number[]
  /** The projects that have a stage of this name: a card drops only on a column its project is in. */
  projectIds: number[]
  folded: boolean
}

export interface ColumnsLoad {
  /** `personal`: the user's own stages (My tasks), else the projects' stages. */
  personal: boolean
  columns: Column[]
  tasks: Task[]
  /** More than a board shows (`BOARD_LIMIT`): the rest are left out. */
  more: boolean
}

export interface DeadlineGroup {
  bucket: Exclude<DeadlineBucket, 'none'>
  label: string
  tasks: Task[]
  /** The milestones due in this bucket, with their progress. */
  milestones: Milestone[]
}

// ---- writes ----

export interface NewComment {
  /** Plain text: Odoo escapes it (no HTML). */
  text: string
  /** `note`: the team only; `message`: emailed to every follower. */
  as: 'note' | 'message'
  /** Partners mentioned (from `mentionable`): Odoo notifies them. */
  mentions?: number[]
}

export interface NewTime {
  hours: number
  /** 'YYYY-MM-DD', today when absent. */
  date?: string
  description: string
}

/** A user named in a change: their id, or `me`, the key's user. */
export type UserPick = number | 'me'

/**
 * A change of a task's fields, for the agents' create_task and update_task (`tasks.ts`' `createWith`, `change`). Absent
 * = unchanged. Each is checked against this Odoo: the stage against the project's, the priority against its priorities.
 */
export interface TaskChange {
  title?: string
  /** Plain text, the whole description (blank lines make paragraphs); '' empties it. */
  description?: string
  /** A stage of the task's project, by id or name. */
  stage?: number | string
  /** One of `SETTABLE_STATES`. */
  state?: State
  priority?: number
  /** 'YYYY-MM-DD' (noon UTC where Odoo keeps a time), or 'YYYY-MM-DD HH:MM:SS' in UTC; null removes it. */
  deadline?: string | null
  /** `assignees` replaces them; `assign` and `unassign` add and remove. */
  assignees?: UserPick[]
  assign?: UserPick[]
  unassign?: UserPick[]
  /** Tags by id or name (an existing tag): `tags` replaces them; `addTags` and `removeTags`. */
  tags?: (number | string)[]
  addTags?: (number | string)[]
  removeTags?: (number | string)[]
}

/** Anything that went wrong with Odoo. `message` is the plain sentence, `said` Odoo's own words. */
export class OdooError extends Error {
  constructor(
    /**
     * auth: the key (or login, database) is refused; noapi: this Odoo plan has no API; missing: no such record, or not
     * yours to see; offline: unreachable; refused: Odoo refused the change (`said` tells why); busy; other.
     */
    readonly kind: 'auth' | 'noapi' | 'missing' | 'offline' | 'refused' | 'busy' | 'other',
    message: string,
    readonly said: string[] = [],
    /** The key at fault, when it is not the API key: `ODOO_DATABASE`, `ODOO_LOGIN`, `ODOO_SITE`. */
    readonly key?: string
  ) {
    super(message)
  }
}

// ---- notifications ----

export type NotificationKind = 'mention' | 'message' | 'todo' | 'assigned' | 'view'

/** What a notification carries back to the app (`SentNotification.data`). */
export interface NotificationData {
  task: number
  /** The chatter messages it is about: what is marked read in Odoo's inbox. */
  messages: number[]
  /** The to-do it is about. */
  todo?: number
}

/**
 * `odoo` of ./data, for the pages. Every call throws an OdooError. `scope` everywhere = the projects picked on the
 * settings page (ids; empty = every project): what a query without a project filter covers.
 */
export interface OdooData {
  me(again?: boolean): Promise<Me>
  /** Every project the user may see, in Odoo's order (sequence, then name); the page groups them by company. */
  projects(): Promise<Project[]>
  /** This Odoo's priorities, lowest first. */
  priorities(): Promise<Priority[]>
  /** The project a board opens on the first time: the first starred one in scope, else the first in scope. */
  boardProject(scope: number[]): Promise<number | undefined>

  choices(facet: Facet, query: Query, scope: number[]): Promise<Choice[]>
  /** A list: any base (`deadlines` as a plain list too), `group` is the page's. */
  list(query: Query, scope: number[], offset?: number): Promise<Page>
  /** Columns: the projects' stages (`board` and the user's views), or the user's personal stages (`mine`). */
  columns(query: Query, scope: number[]): Promise<ColumnsLoad>
  deadlines(query: Query, scope: number[]): Promise<DeadlineGroup[]>
  count(query: Query, scope: number[]): Promise<number>
  /** The stages of these projects (a card's Change stage ▸, a board's columns), in order. */
  stages(projectIds: number[]): Promise<Stage[]>
  personalStages(): Promise<PersonalStage[]>
  /** Tasks by number, those the user may see (a #number typed, a notification's task). */
  byIds(ids: number[]): Promise<Task[]>

  task(id: number): Promise<TaskDetail>
  /** Chatter after the first `offset`, newest first. */
  activity(id: number, offset: number): Promise<{ items: ActivityItem[]; more: boolean }>
  /** People @ may name on this task: its followers, then internal users, matching `text`. */
  mentionable(id: number, text: string): Promise<Partner[]>

  setStage(id: number, stageId: number): Promise<void>
  setState(id: number, state: State): Promise<void>
  /** The user's own stage: only on a task assigned to them. */
  setPersonalStage(id: number, stageId: number): Promise<void>
  assignToMe(id: number): Promise<void>
  /** Undo of Assign to me. */
  unassignMe(id: number): Promise<void>
  setPriority(id: number, priority: number): Promise<void>
  /** Posts a note or a message; returns its id. */
  comment(id: number, comment: NewComment): Promise<number>
  /** Marks a to-do done, with what was done (`feedback`, plain text). */
  todoDone(todoId: number, feedback?: string): Promise<void>
  /** Logs time on a task under the user's name; returns the line's id. */
  logTime(id: number, time: NewTime): Promise<number>
  /** Undo of Log time: the line the user just made. */
  removeTime(lineId: number): Promise<void>
  follow(id: number): Promise<void>
  unfollow(id: number): Promise<void>
  /** A task in the project's first stage, assigned to the user; returns its id. */
  createTask(title: string, projectId: number): Promise<number>
}
