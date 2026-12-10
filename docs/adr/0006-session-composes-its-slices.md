# A session composes its feature slices by name

`Session` (`src/main/sessions/session.ts`) is the composition root of one session, as `src/main/index.ts` is of the
app: its constructor builds each feature's slice (downloads, captures, uploads, tests, findings, notes, apps, agent
artifacts, project files, browsers) by name, through each feature's `main` entry, gives each its host, and lists the
ones whose hooks run in `slices`, in order. It stays that way: a session naming the features it is made of is the end
state, not a step towards registration.

## Considered Options

- **Slices registered through a factory or at import** (`registerSlice(...)`): the hook order would hang on import
  order, and nothing would say that every slice a session needs is there. ADR 0002 turned down the same thing for
  Attachable kinds. The IPC resolvers and `Chat` also need typed members (`session.uploads`, `session.tests`), which a
  registry would hand back as casts.
- **Splitting the constructor into files** (one builder per slice): moves lines without making anything testable or
  smaller to understand (grill C20).
- **A `SessionManager` interface for Session to depend on**: the part of the manager Session calls is narrow; an
  interface would be a third copy of it. Tests give a small typed fake object instead.

## Consequences

Core naming many features is composition, through each feature's `index.ts` (the ESLint module seams), and
`src/architecture.test.ts` keeps runtime import cycles at zero. A new slice is one more member, one more line in the
constructor and, if it has hooks, a place in `slices`.

Session can be built in Node: `session.test.ts` constructs it for real over a temporary folder and userData, with
Electron, telemetry and settings mocked as `mcp.test.ts` does and a fake manager, and covers its own rules on chats
(the cap, closing, reopening, deleting, blank, the load sweep, stale briefings).
