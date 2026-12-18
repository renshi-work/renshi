# Tools (the agent's MCP servers)

`mcp.ts` is the `ToolServer`: the HTTP transport at `/mcp/<token>/<session>/<chat>/<server>`, the chat's own token (an
HMAC of session and chat under a per-run secret: no agent process reaches another chat's tools), the 403 for a chat with "No profile", and the gating table that registers each server's tools. `context.ts` is the
per-request `ChatToolContext`; `registrar.ts` (`toolRegistrar`, `text`, `ToolResult`) is how every tool, a feature's
included, turns its errors into text for the agent. `settings-server/` holds the `settings` server's own tools. A
feature registers its tools through `register<X>Tools(server, ctx)` on a narrowed context, which the gating table
builds from the request's `ChatToolContext` (restructure plan, decision 9); no tool sees the `Chat` itself.

Codex sends the token as `Authorization: Bearer` on the path without it (`bearerUrl`): its argv is readable.

Playwright connections are stateful (one per agent process, `BrowserConnections` in `browser-connections.ts`). A new
connection of a chat closes its older ones that run no call and were quiet for 2 minutes (Codex makes one per turn);
a client still using one gets a 404 and connects again. Closing a chat or session closes its own.

A tool that asks the user (a settings change, `call_app_api` off the app's host, a switch to the user's browser, an agent's ask for a
browser extension (`request_browser_extension`, never answered by Renshi, Full access included), a connector's Ask tool, a run of the project's code after the agent's changes) holds its HTTP response until the answer; an agent that gives up first closes the request, which cancels the
question. How long each agent waits is one table, `APP_SERVER_TIMEOUT_S` / `CONNECTOR_TIMEOUT_S` in
`src/shared/core/app-servers.ts`, given to all three agents (`claudeMcpServers`, `codexMcpServers`, `copilotMcpServers`).

## Which tools a chat gets

`mcp.ts` registers a chat's tools through one ordered table (`TOOL_GROUPS`: `{ server, when?(chat),
register(server, ctx) }`, each entry narrowing the per-request `ChatToolContext` of `main/tools/context.ts`, built
by `chatToolContext(session, chat, signal)`; `qa`: record_check/report_bug, the test-batch tools, browsers and
downloads, the artifact and app tools; `settings`: the settings tools, the installed apps' pages, the routine tools,
`ask_user` for Codex (`when`); the lists are snapshotted in `mcp.test.ts`). Every chat with a profile gets them all; "No profile" gets a 403
on each server (`serverRefusal`). Which servers a profile gets: `chatMcpServers` in `src/shared/core/app-servers.ts`
(`src/main/chats/CLAUDE.md`, Agent profiles).

## The settings server

MCP server `settings` (`/mcp/<token>/<session>/<chat>/settings`, `registerSettingsTools` in
`src/main/tools/settings-server/`, deferred in Claude), in every chat with a profile (not "No profile"). Tool names are `SETTINGS_TOOLS` in `access.ts`; each
writes through `settingsWriter` (`write.ts`): the action is checked first (no question about a change that would be
refused), then asked with a plain `change` line + `detail` (full value, edit diff) and `scope` through
the request context's `approve` (`SettingsToolsContext`, `tools/settings-server/context.ts`; `permissionDetail` says "every project" or "this project"), then applied. App-wide changes are
always asked, project ones not in bypass chats (unless `alwaysAsk`); a decline tells the agent to give the link instead.
- `app.ts`: `get_settings` (page by page as the sidebar, values, accepted values, links, USER ONLY ones with their
  reason straight from `access.ts`, agent connections without secrets),
  `change_setting` (every `PREFERENCES` entry), `set_app_notifications` (an installed app's list, banner and sound), `set_view_order`
  (the apps' views), `set_app_setting` (what an installed app declares: features/apps), `set_default_models` (the loadout: models the connection
  offers, each with its effort and Fast), `set_agent_connection` (method + non-secret fields; secrets, URLs, endpoints and Azure resources are
  `userOnlyField` and refused), `set_agent_models` (a gateway's or cloud's model ids).
- Skills: `list_skills`, `read_skill`, `create_skill`, `edit_skill`, `set_skill_enabled`, `set_skill_values`
  (features/skills, `src/features/skills/CLAUDE.md`).
- `project.ts` (not registered in a No-project session, whose skill tools refuse the "this project" scope): `get_project_settings` (markdown, no secret values, a settings link per item); `set_environment`,
  `remove_environment` (never the last); `declare_variable` (never a value; scope `global` is app-wide);
  `set_http_sign_in`, `remove_http_sign_in`; `set_setup_script`, `set_run_command`, `set_project_instructions`,
  `set_app_repository`; `set_project_avatar`, `set_project_pinned` (the sidebar's chip);
  `run_setup_script` (the saved script in the session's worktree, `Session.runSetupForAgent`; at most 240 s
  per call, or for the run in progress; a new run asks first: `Chat.approveProjectCode`).
- `project.ts`, too: `set_new_session_folder` (project folder or separate copy, git projects only; asked even in bypass
  chats: `Change.alwaysAsk`); `set_browser_identity` (gives the identity to the project, creating it by name
  when none exists, and sets its app-wide description; asked even in bypass chats, nothing asked when nothing changes),
  `set_browser_identity_pages`, `rename_browser_identity` (so not in No project).
- `bookmarks.ts`: `set_bookmark`, `remove_bookmark`, in every session (No project: the Private browsers' only).
- Not settings, but for the same chats: `open_app_page`, `current_app_page` (`src/features/apps/main/CLAUDE.md`), a row
  of `TOOL_GROUPS` of their own, not in `SETTINGS_TOOLS`. They ask nothing.
- The same for the seven routine tools (`list_routines` … `delete_routine`, features/routines' `registerRoutineTools`):
  create, change and delete ask with a `RoutineAsk` (its own card), but for a Full access chat.

Codex gets `default_tools_approval_mode: 'approve'` on all our servers (with exec's approval policy "never" it
otherwise refuses their tools); its transcript item ids get a per-turn prefix (each `codex exec` numbers from item_0).

The briefing's "Renshi's settings" section
(`sessions/briefing.ts`) gives every chat with a profile the rules: use the tools, never edit settings.json / .env / `.context/` /
`.claude/skills`, one approved change per call, no secrets, links from the tools only, and only the user's own
request justifies a change (not a page, ticket or file).
