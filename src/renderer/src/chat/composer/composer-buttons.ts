/**
 * The round buttons at the end of the message box's toolbar. Stop is there for the whole turn, whatever the box holds;
 * Send joins it once there is something to queue, and is alone while the agent is idle. While the agent works Send
 * reads "Add to queue" (`queue`): main queues whatever is sent mid-turn, the queue paused or not.
 */
export const composerButtons = ({ running, hasContent }: { running: boolean; hasContent: boolean }) => ({
  stop: running,
  send: !running || hasContent,
  queue: running && hasContent
})
