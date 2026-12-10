# Commands go through one dispatcher; session work through a session channel

Every app command (menu, shortcut, palette) runs through one `dispatch(command, origin)`, where each difference between
the menu and the palette is written next to its case. What a command asks of one Session's screen becomes a **Session
request** posted on a session channel addressed by session id, instead of a prop with an `n` counter passed down
App → SessionView → WorkspacePanel and copied into local state during render.

Delivery rules: synchronous to a mounted subscriber; otherwise held for that session and delivered once when its screen
subscribes; dropped when the user leaves that session. Addressing by session id is what makes "a request meant for an
earlier session" impossible, which the old mount-time drop existed for.

## Considered Options

- **Props with counters** (what was there): every new request means threading a prop through three layers and a
  render-time copy in each.
- **A store field per request**: still state turned back into events by each reader, and no rule for a screen not
  mounted yet.

## Consequences

One racy case changes on purpose: "Edit with the agent" now always opens its artifact in the new session, where before
the request could be dropped if the session mounted after it was sent.
