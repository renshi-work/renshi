# Browser history

The browsers' history is the app's own: Chromium keeps none for Electron. `store.ts` holds one history per identity
and one for Private browsers, read per project only; its header gives the files and their format.

- Private: never in settings.json, never sent anywhere, never shown to the agent. Kept 90 days, pruned at load and
  then at most once a day as visits come in.
- A visit records its project, whether the user typed it (address bar, a suggestion, a bookmark: `navigateTyped`) and
  whether the agent was acting in the browser. Only http(s) pages; a user name and password and the credential
  parameters (`SECRET_URL_PARAMS` in `src/shared/core/url-secrets.ts`, and `code` beside `state`) are dropped from the
  address, also from older files at load; the same page twice in a row (a reload) is one visit. Recorded by the tab on a navigation or a main-frame
  in-page navigation.
- Read asynchronously, once per history (warmed when a browser opens on it): a visit recorded while it loads gets
  its id at once and lands after the stored ones. Retitles append a line rather than rewrite the file; the file is
  compacted at load. Writes go in order, so appends,
  rewrites and favicons never overlap.
- A deleted identity drops its folder, a removed project its Private visits. Clear sign-ins keeps the history; "Clear
  history" (Settings → Browser → an identity) clears it in every project and keeps the sign-ins.
- Favicons are the ones the pages gave (`../browser.ts`), one per site; nothing is fetched for the history.
- Import from Chrome (`importVisits`, one write): visits with `imported` and no project, shown and counted as `here`
  in every project of the identity, never in a Private history; one already here (same address and time) is skipped.
