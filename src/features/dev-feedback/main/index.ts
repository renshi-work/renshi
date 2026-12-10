/**
 * The dev feedback widget in main (see ../CLAUDE.md). Only ever imported dynamically, behind `import.meta.env.DEV`, so
 * production builds leave it out.
 */
export { registerDevFeedbackIpc } from './ipc'
