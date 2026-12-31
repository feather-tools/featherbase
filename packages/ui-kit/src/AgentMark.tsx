import type { ConversationComment } from './Conversation'

/** #1101: what an agent did through /mcp reads "<person> edited via <token label>": the actor stays the person, and this
 *  chip after the words names the access token the agent used. What is done by hand has none. */
export function AgentMark({ label }: { label?: string }) {
  if (!label) return null
  return (
    <>
      {' '}
      <span data-testid="activity-via" className="rounded-full bg-subtle px-1.5 py-px text-xs text-ink-subtle wrap-anywhere">
        via {label}
      </span>
    </>
  )
}

/** #1955: after a comment's writer: the agent that wrote it, and that the other hand changed it since. `alone`: where no
 *  writer is named before it. */
export function WrittenVia({ comment: { agent, edited }, alone = false }: { comment: Pick<ConversationComment, 'agent' | 'edited'>; alone?: boolean }) {
  return (
    <>
      <AgentMark label={agent?.token_label} />
      {edited && <span data-testid="comment-edited" className="text-xs">{alone && !agent ? '' : ', '}edited{'by_hand' in edited ? ' by hand' : <AgentMark label={edited.agent.token_label} />}</span>}
    </>
  )
}
