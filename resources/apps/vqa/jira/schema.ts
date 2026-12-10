import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import type { Base, Filters } from './types'

/** The app's tabs. */
export const views = sqliteTable('views', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  base: text('base').$type<Base>().notNull(),
  /** The words searched. */
  text: text('text').notNull(),
  filters: text('filters', { mode: 'json' }).$type<Filters>().notNull(),
  jiraFilter: text('jira_filter'),
  layout: text('layout').$type<'columns' | 'list'>().notNull(),
  notify: integer('notify', { mode: 'boolean' }).notNull(),
  position: integer('position').notNull()
})

/** The Renshi sessions linked to a ticket. Their title and status are Renshi's, read live (useSessions). */
export const ticketSessions = sqliteTable(
  'ticket_sessions',
  {
    /** Jira's id of the ticket, which stays when it moves to another space (its key changes). */
    issueId: text('issue_id').notNull(),
    sessionId: text('session_id').notNull(),
    linkedAt: integer('linked_at', { mode: 'timestamp_ms' }).notNull()
  },
  (t) => [primaryKey({ columns: [t.issueId, t.sessionId] })]
)

/** The notifications: one per ticket, its latest news. Jira keeps no such list. */
export const news = sqliteTable('news', {
  ticketId: text('ticket_id').primaryKey(),
  at: integer('at').notNull(),
  notification: text('notification', { mode: 'json' }).notNull()
})

/** What was told already, so the same comment or change is never news twice. */
export const told = sqliteTable('told', {
  event: text('event').primaryKey(),
  at: integer('at').notNull()
})

/** What the app remembers between launches, by name. */
export const memory = sqliteTable('memory', {
  name: text('name').primaryKey(),
  value: text('value', { mode: 'json' }).notNull()
})
