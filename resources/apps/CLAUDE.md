# Included apps

The apps shipped with Renshi (words and rules: `src/features/apps/CLAUDE.md`).

`resources/apps/vqa/<name>/`, shipped as `extraResources`; `src/features/apps/main/build/sdk.test.ts` builds them and
`pnpm typecheck:apps` checks them against the SDK.

- Linear: `/` sends on to `/issues` (with a replace: the reason `src/features/apps/renderer/host/CLAUDE.md` times replaces), under the
  layout route `shell.tsx`, showing only the teams picked on `/settings` (none = every team). The list's query state
  (`tab`, `closed`, `group`, `order`, `filter`, `q`) is written with a replace, defaults left out; previous / next
  (j/k) follow the list named in the link's state. Key `LINEAR_API_KEY` goes as its `Authorization`; `checkKey` asks
  `viewer`. Table `issue_sessions`: the sessions linked to an issue, by Renshi (`onSession`) or Link session.
- Jira (Jira Cloud): keys `JIRA_SITE`, `JIRA_EMAIL`,
  `JIRA_TOKEN`; a token with scopes goes through api.atlassian.com. `types.ts` is the contract between its parts.
  Everything put in an address goes through `enc`: other people's text must never bring a `{{KEY}}` there.
- Jira's API has no comment replies: a reply mentions and quotes its parent and stores it in the comment property
  `vqa.parent`. Its menus never name the current value as an item. Drag to rank offers Undo on the toast.
- Odoo Project (17 to 19): `client.ts` speaks JSON-RPC up to 18 and JSON-2 from 19, asking the version without a
  key; `describeKeys` shows the fields that version needs (`ODOO_LOGIN` and `ODOO_DATABASE` up to 18, sent in the
  body). `types.ts` is the contract, `tasks.ts` the data, `news.ts` the minute's notifications (read synced with
  Odoo's inbox for an "inbox" user). On 18 to 19.2 only an administrator's key reads tracked values: History says the
  change's kind for others (`activity.ts`); from saas~19.3 they are in the message's body, for any key.
- Odoo's connector is Odoo's own MCP server, `{{ODOO_SITE}}/mcp` (and `X-Odoo-Database`): Odoo 19.4+/20 or a module
  adding `/mcp` (else its Tools tab says "No MCP server at this address"), with the tools its administrator exposes. It
  takes `ODOO_MCP_KEY`, optional: from saas~19.4 a key has one scope, RPC for the API, MCP for `/mcp` (`scopedKeys`).
  `describeKeys` shows it where `/mcp` answers, with each key's scope; `checkKeys` tries it there.
- Odoo's own tools (server `odoo`, `insteadOf: "default"`): the agents get them while Odoo's MCP server is not given
  (`serverGiven`: before 19.4, no MCP key, off, an error, not listed yet). `tools.ts` (`mcp/odoo.ts` exports them): Odoo's reads, short-named (`initial_context`,
  `get_models`, `get_fields`, `search`, `read_group`: `formatted_read_group` from 19), project tools (`find_tasks`,
  `read_task`; writes ask: `create_task`, `update_task`, `post_message`, `log_time`). Domains are read by `literal.ts`,
  never evaluated. `instance.ts` holds the one client server.ts and the tools share.
- Azure DevOps (Boards): keys `ADO_ORG` and `ADO_PAT`. Writes are JSON Patch, their text never carrying `{{`. No
  connector: Microsoft's signs in with Entra ID only. People are found in Graph (its own search matches a name's start).
- Mail (any IMAP / SMTP mailbox): `resources/apps/vqa/mail/CLAUDE.md`.
- Testing (`vqa/testing`, preinstalled): the Playwright feature as an app (`src/features/tests/CLAUDE.md`, "Since
  Testing"); the batches of before come from `session.oldTestBatches`, shown read-only (`old.ts`). `types.ts` is the contract; `testing.ts` the logic without a screen (`listing.ts`, `batches.ts`, `reading.ts`), given
  a `Host` so its tests run a fake session with real commands. Playwright runs as the session's jobs, with `reporter.ts`
  (CommonJS, 1.40+) writing files that `batches.ts` reads every 300 ms; `words.ts` makes its messages plain, each rule tried
  on messages recorded from 1.45 to 1.66.
- Testing's `tools.ts` are the tools of pages and agents alike (`tool()`, exported for agents by `mcp/tests.ts`; pages
  call `mcp.tests`, typed in `app.tsx`), `agent-text.ts` what agents read. Its tests mock `@renshi/server`'s `tool()`. `real.test.ts` and `set-up.test.ts` need a real Playwright (`RENSHI_PLAYWRIGHT`); the latter runs the code
  of the `practices.md` both skills carry, as written.
- Testing's pages (`app.tsx`'s routes, `paths.ts`): `pages/`, the two sides (`cases.tsx`, `results.tsx`), a batch
  (`batch.tsx`) and one test (`result.tsx`). `tree.ts` (the list's tree, folding, search and filters) and `ask.ts` (what goes
  to the chat) are pure and tested. Pages start batches with server.ts's `run` (its name, again, only), read through the
  tools; Ask the agent puts what to ask in the item (no SDK op writes the message box).
