# Odoo tools for every Odoo

Odoo Project gives agents Odoo's own MCP server (`{{ODOO_SITE}}/mcp`, with `ODOO_MCP_KEY`). That server exists only
from saas~19.4 and 20, and from 19.4 only with a key of the MCP scope. On Odoo 17, 18 and 19.0–19.3, and on 19.4+ when
the user has no MCP key, agents get no Odoo tools and fall back to bash (DUC-1628). This plan gives the app tools of
its own, run on the API key it already has.

## What we found

**Odoo's own server** (saas~19.4, 20; Enterprise modules `ai`, `ai_mcp`; from the docs and a public copy of
Enterprise 20's tool definitions, read for their interface only):

| Tool | Arguments | Gives |
|---|---|---|
| `ai_tool_mcp_retrieve_initial_context` | none | the user, timezone, company and companies; "dates are UTC" |
| `ai_tool_get_models` | none | `id\|model\|description`, the models the user may read |
| `ai_tool_get_fields` | `model_name`, `include_description` | `field\|label\|type\|sortable\|groupable\|readonly\|…` |
| `ai_tool_search` | `model_name`, `domain` (a Python-literal string), `fields`, `offset`, `limit` (50, max 200), `order` | `{records, total_count, pagination}`; only `display_name` without `fields` |
| `ai_tool_read_group` | `model_name`, `domain`, `groupby` (`date:month`), `aggregates` (`amount:sum`), `having`, `offset`, `limit` (100, max 500), `order` | `{groups}` |

Writing tools (create, update records) are off by default there; an administrator exposes server actions one by one.

**The external API by version** (checked in `odoo/odoo` 17.0, 18.0, 19.0, saas-19.1–19.3):

- Transport: `/jsonrpc` `execute_kw` on 17 and 18 (`ODOO_LOGIN`, `ODOO_DATABASE`), JSON-2 from 19 (named arguments
  only, `ids` apart). The app's `client.ts` already does both, with the version, companies and errors handled.
- Grouping: `read_group(domain, fields, groupby, lazy)` on 17/18, deprecated on 19.0, **removed from saas~19.1**;
  `formatted_read_group(domain, groupby, aggregates, having, …)` from saas~18.2 / 19.
- Models: plain users cannot read `ir.model`; `ir.model.get_available_models()` lists what they may read, 17 to 19.
- `fields_get`: `group_operator` on 17, `aggregator` and `groupable` from 18.
- `name_search(name, args)` on 17/18, `(name, domain)` on 19. `message_post` returns `[id]` on 19.
- Methods starting with `_` or marked `@api.private` are refused over RPC on every version.
- Tasks: `state` (`01_in_progress` … `1_done`, `1_canceled`) on 17–19; `date_deadline` a datetime; priority 0–1 on
  17/18, 0–3 on 19; `allocated_hours`; timesheets need `allow_timesheets` and an employee.

**What the community servers learnt** (ivnvxd/mcp-server-odoo, erpipe/mcp-odoo, pantalytics/odoo-mcp-pro): default to
few fields (all fields of `res.partner` is ~127k tokens), never html or x2many unless asked; cap text; always give the
total and the next offset; never turn a domain that does not parse into `[]`; dates as `YYYY-MM-DD HH:MM:SS`; integers
not floats; unknown field names answered with close matches.

**What the app has** (`resources/apps/vqa/odoo/`): `odooTasks(odooClient(fetch, memory))` reads projects, stages,
tasks (lists, one task with its chatter, to-dos, time, followers) and writes stage, state, priority, assign me,
comment (note or message, with mentions), log time, follow, create task, to-do done. Missing: title, description,
deadline, tags, other assignees, milestone. `items.ts` already writes a task as Markdown for agents.

**What Renshi has**: an app's own tools (`tool()` of `@renshi/server`, `mcp/<name>.ts`, bundled with server.ts so they
share its client and `fetch`; `readOnly` → Allow, others Ask; `untrusted` fences others' words). Nothing lets an own
server stand in for a vendor's: every server of the manifest runs.

## The plan

1. **An own server that stands in for a vendor's** (framework): `AppOwnServerDef.insteadOf: '<server>'`. The chats get
   the own tools only while the named server is not given (off, missing, waiting for a key, refused), never both. The
   Tools tab shows both cards; the one not in use says why ("In use while Odoo's MCP server is not connected").
2. **Odoo Project's tools** (`mcp/odoo.ts`, server `odoo`, `insteadOf: "default"`), on one shared client:
   - Reads, as Odoo's own (names, arguments, limits, answers), so an agent and a skill work the same before and after
     19.4: initial context, models, fields, search, read group (`read_group` or `formatted_read_group` by version).
   - Project, for what agents do most, on the app's helpers: find tasks, read a task (as `items.ts` writes it, its
     chatter `untrusted`), create a task, update a task (stage, state, assignees, deadline, priority, tags, title,
     description), post a note or a message, log time.
   - Safety: reads Allow; writes Ask; model and method names checked (`^[a-z_][a-z0-9_.]*$`), every value through the
     client's `body()`; no delete and no generic write.
3. **The build-app skill**: an own server may stand in for a vendor's where the vendor's is missing (the rule "never
   write tools of your own for it" reworded), with Odoo as the example.
4. **Checks**: unit tests on a fake Odoo per version (17 JSON-RPC, 19.0 JSON-2, saas~19.1 without `read_group`), the
   framework's choice of server, and `pnpm try` screenshots of the Tools tab on 18 and 19.4.

## Open questions

- Generic writes (create or update any record), as Odoo's off-by-default tools, or Project writes only?
- On 19.4+ with an MCP key, keep only Odoo's server (the app's tools step aside), or offer both?
- Tool names: Odoo's own (`ai_tool_search`) or shorter (`search`, `read_group`)?
