/**
 * The round buttons at the end of the message box's toolbar. Stop is there for the whole turn, whatever the box holds;
 * Send joins it once there is something to queue, and is alone while the agent is idle. While the agent works and the
 * queue is not paused, Send reads "Add to queue" (`queue`): the message waits for the turn's end. A paused queue holds
 * only what was queued before: Send stays Send.
 */
export const composerButtons = ({ running, hasContent, queuePaused }: { running: boolean; hasContent: boolean; queuePaused: boolean }) => ({
  stop: running,
  send: !running || hasContent,
  queue: running && hasContent && !queuePaused
})
