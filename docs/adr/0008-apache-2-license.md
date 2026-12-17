# Renshi is licensed under Apache-2.0

Status: accepted (2026-12-10).

Renshi's source code is open source under the Apache License 2.0 (`LICENSE`). The copyright holder is Neocap SRL
(`NOTICE`). The packages in `packages/` carry the same license. Each included app (`resources/apps/vqa/<name>/`) has a
`LICENSE` and a `NOTICE` of its own: "Make my own copy" and Share take its folder out of Renshi.

Why Apache-2.0 rather than another license:

- We would rather have Renshi spread than guard it. Apache, like MIT, lets anyone use, change, sell or host it, with
  no obligation to publish their changes.
- Unlike MIT, Apache has an explicit patent license (section 3). Each contributor licenses the patent claims they can
  license that their contribution necessarily infringes, alone or combined with the work it was sent to. Anyone who
  sues claiming that the work infringes a patent loses the patent licenses they had for it. Companies' lawyers know
  Apache and accept it.
- Apache gives no permission to use our trade names, trademarks or logo, except as needed to describe where the code
  comes from and to reproduce `NOTICE` (section 6). `TRADEMARK.md` says what we ask of forks, and which files the
  Apache license does not cover.

What follows from it:

- **No CLA or DCO.** Apache section 5 says that a contribution sent to the project is licensed under Apache itself,
  unless the contributor explicitly states otherwise. We get the same rights as everyone else, and we need no more:
  section 4 lets anyone, Neocap included, distribute their modifications, or a derivative work as a whole, under other
  terms, as long as they meet Apache's conditions for the original material, which keeps its Apache terms.
- **Others may build on us commercially.** Someone may sell a closed fork or a hosted version. That is the trade
  we accepted for distribution.
- **Dependencies must fit.** A dependency shipped in the app must allow use in an Apache-licensed product: MIT, ISC,
  BSD, Apache and similar. No GPL or AGPL in the app. Before adding one, check its license
  (`pnpm licenses list --prod`). LGPL, MPL, source-available and proprietary licenses need a review first: whether we
  may ship the dependency, and what its license requires in the shipped build (a notice, its source, a replaceable
  library). The known case is FFmpeg (LGPL), a separate library inside Electron: `THIRD-PARTY-NOTICES.txt`, installed
  with the app, gives its license and where its source is.
- Three dependencies are not plain permissive, as of this decision:
  - `@anthropic-ai/claude-agent-sdk` is not open source. Its license file says "All rights reserved" and points to
    Anthropic's legal agreements. Our license does not cover it: shipping it in the app rests on Anthropic's terms.
  - `lightningcss` (MPL-2.0) only serves the renderer build. `electron-builder.yml` leaves it out of the app.
  - `sentry` (the Sentry CLI, FSL-1.1-Apache-2.0) comes in through `@sentry/electron` (its build-time bundler
    plugins). Its license allows any use except a "Competing Use". The app never uses it, and `electron-builder.yml`
    leaves it out of the app.
- Third-party files copied into this repository keep their own licenses. `README.md` lists them. `NOTICE` holds only
  our copyright line and the notices that Apache section 4 makes us pass on, because whoever redistributes Renshi has
  to pass on its notices too.
