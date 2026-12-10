# Every IPC call is a contract; events share one channel

Every call between renderer and main is declared once in a contract (`defineContract`) and both ends are built from
it; `window.api` is generated from the `CONTRACTS` list. Events are declared in contracts too, but all of them travel
on the single `app:event` channel as `{ type: '<contract>:<event>', … }`, because the renderer relies on their global
order (a session's meta before its chats before their items), which separate channels would not guarantee.

## Consequences

`@vqa/app`'s `api` is an explicit façade over the contract clients, so renaming a call never breaks an installed app at
run time. `implement` checks the sender once (the app window's main frame); handlers never receive the IPC event.

Contracts trust the window's main frame, and only vQA's code runs there (F47, accepted): its shapes are held by
TypeScript, and the window's CSP runs no script but vQA's own. App pages run in frames of their own (ADR 0007), with no
`window.api`; what they ask comes through the frame's port, whose operations zod checks one by one
(`src/features/apps/shared/frame.ts`) before the parent runs them as that app.
