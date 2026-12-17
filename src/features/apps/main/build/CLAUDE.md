# Building an app

- `compile.ts` `buildApp`: Rolldown, in main, bundles the app for the browser as CommonJS with `HOST_MODULES`
  (`@renshi/app-sdk`) external, so React, React Router, `@renshi/ui`, `@renshi/app`, lucide-react, recharts and date-fns are
  the renderer's own copies (one React, one router context). It wraps the result into one ES module whose default
  export takes the host's `require`; the renderer imports it from a blob (CSP `script-src blob:`). Unresolved imports
  are errors; imported .css is collected. An app written before the rename (`@vqa/…` imports, a `vqa` manifest field)
  builds and runs as is: `hostModuleId`, `manifestField`.
- A build reads only the app's folder and its packages' (N1): the `appBoundary` plugin's `load`, on all three bundles
  (page, server.ts, schema.ts), refuses any module whose real path is outside them (an absolute import, a `?.css` id, a
  link leading out), and the folder walk refuses a link leading out ("… is outside the app's folder").
- server.ts and the modules of the app's own tools (`mcp.<name>.tools`) are one Node program: `serverProgram` makes its
  entry (server.ts's exports, the modules under `__renshiMcp`), so an app with only `mcp/` needs no server.ts. Bare
  imports stay external: the child gives Drizzle, date-fns and zod (`server/CLAUDE.md`).
- Builds are kept (`cache.ts`: the last 16, keyed by folder and `appFingerprint`, each source or icon file's path, size
  and time, and the SDK) while the files stay the same, so a page mount, check_app and the install button reuse one; a failed build is tried again. A key's
  check builds only server.ts (`buildServer`). `nextMigration` and the install button's `triedMigrations` are kept the
  same way (the latter also by the database's size and time).
- The app's class names are built with Tailwind's `compile()` on `@renshi/design/theme.css`'s `@theme` /
  `@custom-variant` / `@utility`, imported `?raw`, so an app gets Renshi's tokens.
- `manifest.ts` (zod) checks the manifest field by field: reading is lenient (a bad field or key is left out and named
  in `problems`, so nothing hides an installed app); `buildApp` and Install / Update / Publish (`assertReady`) refuse
  while there are problems (`readStrictManifest`). `iconData` reads only inside the app's folder (real paths).
- A manifest may say `renshi.sdk` (a semver range, missing = `^1`): `buildApp` refuses an app this SDK does not meet, in
  a plain sentence (`sdkMismatch`).
- `packages.ts`: an app's `dependencies` are installed with the user's npm into `<userData>/app-packages/<hash>/`,
  never the app's folder; Rolldown's `resolve.modules` and server.ts's require read from there. Drizzle is main's own
  (no npm).
- Only registry packages come in (F15a): `dependencySpecProblem` takes a version, range, tag or `npm:` alias of one;
  `npm install --package-lock-only` resolves first and `lockProblem` refuses any `resolved` (transitive too) that is
  not a configured registry's tarball; then `npm ci --ignore-scripts`, and `linkLeaving` refuses a link out of the
  folder. Packages with install scripts go in `.powers.json` (with `uses`, what their code names: `server/powers.ts`); `runPackageScripts` (`npm rebuild`, once:
  `.scripts-ran`) runs them only for code the user trusts (an installed app, a preview allowed: `server/server.ts`).
- `sdk.test.ts` builds the included apps and holds the SDK surface (`renderer/runtime/CLAUDE.md`).
- Not done: packaging. `tailwindcss` and `rolldown` with its native `@rolldown/binding-*` must be in the packaged app
  for each arch, and electron-builder's files list drops `@tailwindcss/**`.
