# A page an MCP server ships runs in a frame of its own

Status: accepted (2026-12-16).

An MCP server can ship a page for a tool's result (MCP Apps, SEP-1865). Nobody reviewed that page: it comes with a
connector, may change at each call, and is shown without the user asking. Renshi shows it as an **Interactive result**,
treated as hostile. It is not an app page (docs/adr/0007): it gets no kit, no port and no rights.

- **A scheme of its own**, `renshi-result://<host>/<page>`, rather than `srcdoc` or a `blob:` address. Both of those
  inherit the window's CSP and cannot be given their own as a header; a scheme gives each page its header, a real origin
  to check messages against, and a name in the rules for the window's frames.
- **The host is a hash of the session, the chat and the server, one label long.** A site to Chromium is the registrable
  domain: hosts under one parent shared a renderer process, single labels each got their own (probed on Electron 45). Two
  pages of one server in one chat share an origin.
- **No second sandbox frame.** The standard asks web hosts for an outer frame on another origin, because they cannot
  serve the page with headers. Here main serves it with its CSP and refuses its navigations, which an inner frame would
  not add to.
- **Its CSP starts from nothing**, plus the sites the server declared, each checked (`main/page-csp.ts`): only `https:`
  and `wss:` origins, no wildcard over a public suffix, nothing on this computer or a private address. The header names them.
- **A press is Renshi's word, not the page's.** A page may open a link or draft a message only once per press. The page
  could always say it was pressed, so main watches the window's input before any page gets it, and the window's own hit
  test says which frame was under it.
- **The official package, behind one file** (`renderer/bridge.ts`), pinned to 1.7.5: it knows the protocol, and version 2
  wants another MCP SDK. It gets no MCP client, so it cannot forward what Renshi did not decide, and a transport of ours:
  the official one accepts any origin and has no limit of size or rate.
- **The public suffix list** (`tldts`) is in main only, for the header ("Loads from mobbin.com" for its subdomains) and to
  refuse `*.co.uk`.

## Accepted

- **WebRTC leaves.** `connect-src` does not cover it, so a page can send what it has been given to a server of its
  choice by STUN. What it has is its own tool's input and result, which its server knows already.
- **A declared name may resolve to a private address.** Addresses are checked as written, not where DNS sends them.
- **A pressed page can write the clipboard** with `document.execCommand('copy')`, as any web page can. It cannot read it.
- **A page may share its process** with another page of the same server in the same chat, and no other.
