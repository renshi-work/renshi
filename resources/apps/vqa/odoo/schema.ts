import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import type { Base, Filters, Group } from './types'

/** The app's tabs: the four defaults (`mine`, `board`, `deadlines`, `all`) and the user's own. */
export const views = sqliteTable('views', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  base: text('base').$type<Base>().notNull(),
  /** The words searched. */
  text: text('text').notNull(),
  filters: text('filters', { mode: 'json' }).$type<Filters>().notNull(),
  layout: text('layout').$type<'columns' | 'list'>().notNull(),
  group: text('group').$type<Group>().notNull(),
  notify: integer('notify', { mode: 'boolean' }).notNull(),
  position: integer('position').notNull()
})

/** The Renshi sessions linked to a task. Their title and status are Renshi's, read live (useSessions). */
export const taskSessions = sqliteTable(
  'task_sessions',
  {
    taskId: integer('task_id').notNull(),
    sessionId: text('session_id').notNull(),
    linkedAt: integer('linked_at', { mode: 'timestamp_ms' }).notNull()
  },
  (t) => [primaryKey({ columns: [t.taskId, t.sessionId] })]
)

/** The Renshi project a session on a task of this Odoo project was started in: the next one starts there too. */
export const projectFolders = sqliteTable('project_folders', {
  odooProject: integer('odoo_project').primaryKey(),
  /** The Renshi project's path (its id). */
  project: text('project').notNull(),
  at: integer('at', { mode: 'timestamp_ms' }).notNull()
})

/** The notifications: one per task, its latest news. */
export const news = sqliteTable('news', {
  taskId: text('task_id').primaryKey(),
  at: integer('at').notNull(),
  read: integer('read', { mode: 'boolean' }).notNull(),
  notification: text('notification', { mode: 'json' }).notNull()
})

/** What was told already, so the same message or to-do is never news twice. */
export const told = sqliteTable('told', {
  event: text('event').primaryKey(),
  at: integer('at').notNull()
})

/** What the app remembers between launches, by name: `known` (the Odoo and the key's user), `news` (the checks' place). */
export const memory = sqliteTable('memory', {
  name: text('name').primaryKey(),
  value: text('value', { mode: 'json' }).notNull()
})
