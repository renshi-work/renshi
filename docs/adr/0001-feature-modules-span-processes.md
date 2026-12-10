# Feature modules span processes

A product feature lives in one folder, `src/features/<name>/`, holding its `main/`, `renderer/` and `shared/` code, its
tests and its own `CLAUDE.md`, rather than being split across `src/main`, `src/renderer` and `src/shared` as Electron
projects usually are. Changing one feature meant editing 20 to 80 files in four trees; a feature folder keeps a change,
its tests and its notes in one place. The cost is two `include` lines per tsconfig, a Tailwind `@source`, and ESLint
rules that keep each process to its own side and the rest of the code to each folder's `index.ts`.

## Considered Options

- **A `features/` folder inside each process tree** (`src/main/features/x`, `src/renderer/src/features/x`): no build
  change, but one feature stays split across three trees, which is the problem being solved.
- **A pnpm package per process** (`@vqa/main`, `@vqa/renderer`…): the same layering with package boundaries on top.
  Packages are kept for modules with more than one consumer (the design system, an app SDK, platform helpers).

## Consequences

The first feature moved was Downloads (2026-12-05), with its IPC declared once as a contract
(`src/shared/ipc-contract.ts`) and the session's part of it as a slice behind a host interface. Code that switches over
every kind of Attachable still holds each kind's case until a second kind moves and shows what a registry needs.
