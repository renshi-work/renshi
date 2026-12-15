# Renshi is licensed under Apache-2.0

Status: accepted (2026-12-10).

Renshi's source code is open source under the Apache License 2.0 (`LICENSE`). The copyright holder is Neocap SRL
(`NOTICE`). The packages in `packages/` carry the same license. Each included app (`resources/apps/vqa/<name>/`) has a
`LICENSE` and a `NOTICE` of its own: "Make my own copy" and Share take its folder out of Renshi.

Why Apache-2.0 rather than another license:

- We would rather have Renshi spread than guard it. Apache, like MIT, lets anyone use, change, sell or host it, with
  no obligation to publish their changes.
- Unlike MIT, Apache grants a patent license from every contributor, and it ends that license for anyone who sues
  over patents in Renshi. Companies' lawyers know it and accept it.
- Apache gives no right to our name or logo (section 6), beyond saying where the code comes from. `TRADEMARK.md`
  keeps the logo and app icons out of the Apache license and asks forks to use their own name and logo; registering
  "Renshi" as a trademark is what would let us enforce that.

What follows from it:

- **No CLA or DCO.** Apache section 5 says that a contribution sent to the project is licensed under Apache itself,
  unless the contributor says otherwise. We get the same rights as everyone else, and we need no more, because
  under Apache we can already use the code commercially. A CLA would only matter if we later wanted to relicense
  under stricter terms: code contributed without one would stay Apache.
- **Others may build on us commercially.** Someone may sell a closed fork or a hosted version. That is the trade
  we accepted for distribution.
- **Dependencies must fit.** A dependency shipped in the app must allow use in an Apache-licensed product: MIT, ISC,
  BSD, Apache and similar. No GPL or AGPL in the app. Before adding one, check its license
  (`pnpm licenses list --prod`).
- Three dependencies are not plain permissive, as of this decision:
  - `@anthropic-ai/claude-agent-sdk` is under Anthropic's own terms (all rights reserved). It is a dependency, not
    part of our source code, so our license does not cover it. The app ships it as it ships any dependency.
  - `lightningcss` (MPL-2.0) only serves the renderer build. `electron-builder.yml` leaves it out of the app.
  - `sentry` (the Sentry CLI, FSL-1.1) comes in through `@sentry/electron` (its build-time bundler plugins). The app
    never uses it, and `electron-builder.yml` leaves it out of the app.
- Third-party files copied into this repository keep their own licenses, next to them. `NOTICE` lists them.
