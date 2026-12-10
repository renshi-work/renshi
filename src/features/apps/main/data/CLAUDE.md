# App databases and migrations

- Each holder's data folder holds `data.sqlite` (`node:sqlite`, `appDb`). Pages read it through `useSql`, `useStored`
  (table `vqa_kv`, for settings-like values) or server.ts. Main tells an app's pages when its database changed (the
  contract's `data` event, from main's `total_changes` and `PRAGMA data_version`, which moves when the server host's
  connection commits; both connections wait 5 s for the other's write).
- Tables: an app declares them in `schema.ts` with Drizzle and queries them in server.ts (`drizzle({ client: sqlite })`).
  `drizzle-orm` / `drizzle-kit` are pinned at 1.0.0-rc.6: stable has no node:sqlite driver.
- `migrations.ts`: `nextMigration` writes the migration schema.ts needs into the app's `drizzle/` through Drizzle Kit
  in a confined one-shot child (`server/process.ts` `runSchema`): schema.ts is the app's code, and Drizzle Kit exits
  the process on a schema it refuses (what it printed is the error). `tryMigrations` tries them on a copy of a database.
- `migrateApp` runs the missing ones on a copy that then replaces the database (foreign keys off, checked after); the
  last 5 databases are kept in the data folder's `backups/`. A database is never migrated in place: a failed migration
  leaves it as it was, the installation runs the last version that opened and shows `AppUpdateNotice` (Fix with the
  agent).
- check_app (`checkAppDatabase`) writes the migration, asks about renames (its `renamed` parameter), asks before a
  migration deletes a published column and tries it on every installation's data. Install / Update app refuses an app
  whose tables were not checked or whose migrations fail.
- App and agent SQL (`apps:sql`, `app_sql`, a `migration.sql` the agent edits) may not reach another file: `noAttach`
  (an authorizer denying ATTACH / DETACH, so `VACUUM INTO` too) is on `appDb`'s connection and every one migrations,
  trials and `prepareMigration` open; Renshi's own copy runs inside `asRenshi`. Node 22 has no `setAuthorizer`, so
  `data.test.ts` and the guard's migration tests skip there; CI runs Node 24, as Electron does (`ELECTRON_RUN_AS_NODE=1 electron node_modules/vitest/vitest.mjs`).
