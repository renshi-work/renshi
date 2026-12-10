# Attachable kinds are a closed union composed in core

Each feature defines its own Attachable kinds (types, and one kind definition per process: title, prompt section,
label, icon…), but the `Attachable` union and the per-process `KINDS` tables are written out in core composition files
with `satisfies`, so a new kind fails `pnpm typecheck` until shared, main and renderer all handle it. Features may
import the kind *types* (a leaf file), never the composition files.

## Considered Options

- **Runtime registration** (`registerKind(...)` at import): depends on import order and loses exhaustiveness.
- **TypeScript module augmentation** (each feature adds its member to the union): implicit, depends on which tsconfig
  includes the file, and can drop a kind silently.

## Consequences

The code says `Attachable`; persisted and wire names keep the old word (`artifacts`, `attached`, `artifactId`,
`vqa-artifact://`), so no session file is migrated. Side effects of a kind (cancelling a running download, deleting an
upload's parts) are session slice hooks, not kind entries.

The renderer questions core used to branch on with `kind ===` (which paperclip group offers it, what a click on its pill
opens, whether it holds text for "Insert as text", which whole item a reference stands for, what goes under a sent
message) are kind members too (`paperclip`, `open`, `inlineText`, `refersTo`, `pill.Preview`, `pill.AfterMessage`,
`selfDescribing`), asked through pure helpers in `@/attachables`. `open` may return a function: kept to navigation
(an app item opening in its app); data side effects stay slice hooks.
