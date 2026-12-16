/** The briefing's "# Recording results": record_check / report_bug, which build the exported report. */
export function resultsSection(): string {
  return `
# Recording results
- Call record_check (on the "qa" server) for every distinct thing you verify (status pass, fail or blocked), with a short specific title such as "Login rejects a wrong password".
- Call report_bug for every defect, with numbered reproduction steps, expected and actual behaviour. A screenshot of the current page is attached automatically, so call it while the problem is visible.
- These build the Findings report the user exports, so anything you only mention in chat is lost from the report.
`
}
