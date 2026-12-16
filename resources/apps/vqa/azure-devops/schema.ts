import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import type { Base, Filters, Grouping, Sort, View } from './types'

/** The app's tabs. */
export const views = sqliteTable('views', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  base: text('base').$type<Base>().notNull(),
  /** The words searched. */
  text: text('text').notNull(),
  filters: text('filters', { mode: 'json' }).$type<Filters>().notNull(),
  /** base `query`: the saved query's id and project. */
  adoQuery: text('ado_query', { mode: 'json' }).$type<{ id: string; project: string }>(),
  layout: text('layout').$type<'columns' | 'list'>().notNull(),
  /** The sections of the list, the lanes of the board. */
  group: text('group').$type<Grouping>().notNull().default('state'),
  /** The list's rows under their parents. */
  hierarchy: integer('hierarchy', { mode: 'boolean' }).notNull().default(false),
  /** The columns its list leaves out, and its board's. */
  hidden: text('hidden', { mode: 'json' }).$type<View['hidden']>().notNull().default([]),
  /** Its board's order within each column. */
  sort: text('sort', { mode: 'json' }).$type<Sort>().notNull().default({ by: 'changed', desc: true }),
  notify: integer('notify', { mode: 'boolean' }).notNull(),
  position: integer('position').notNull()
})

/** The Renshi sessions linked to a work item. Their title and status are Renshi's, read live (useSessions). */
export const workItemSessions = sqliteTable(
  'work_item_sessions',
  {
    /** Azure DevOps' id of the work item. */
    itemId: text('item_id').notNull(),
    sessionId: text('session_id').notNull(),
    linkedAt: integer('linked_at', { mode: 'timestamp_ms' }).notNull()
  },
  (t) => [primaryKey({ columns: [t.itemId, t.sessionId] })]
)

/** The notifications: one per work item, its latest news. Azure DevOps keeps no such list for an app. */
export const news = sqliteTable('news', {
  itemId: text('item_id').primaryKey(),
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
