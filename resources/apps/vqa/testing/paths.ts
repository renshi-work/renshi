/**
 * The pages of Testing, by path (the routes of `app.tsx`). The tools open the deep ones from the chat's row, so they stay
 * the same: a chat keeps them.
 *
 *   /cases                  Test cases: the list, its search, filters and ticks
 *   /cases/<test>           one test, on its latest result on the environment picked
 *   /results                the session's batches
 *   /batches/<n>            one batch
 *   /batches/<n>/output     its command and what Playwright printed
 *   /batches/<n>/<test>     one test of it
 */

/** The page that shows a batch, or one test of it: what the chat's row opens. */
export const batchPath = (number: number, test?: string) => `/batches/${number}${test ? `/${test}` : ''}`

export const casePath = (test: string) => `/cases/${test}`
