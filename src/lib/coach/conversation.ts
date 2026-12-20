/**
 * Which earlier messages belong to the conversation Coach is answering.
 *
 * Coach keeps one chat per league. Before this, every turn re-sent the last
 * messages of that chat, whatever they were about, so an old trade talk
 * answered a new one. Bug (2026-12-14, Isaiah, Dynasty Disasters): he asked
 * about Allen, Strange and Washington for Colston Loveland; on the next turn
 * Coach answered about Stroud for the 2027 1st, from his Dec 11 chat, then
 * said Stroud was on his roster.
 *
 * A conversation starts at the later of:
 *   - the moment the user tapped "New conversation" (`startedAt`);
 *   - the first message after a quiet gap of CONVERSATION_GAP_MS.
 * Only messages from that point are sent to the model. The chat still shows
 * the older ones, under a divider that says Coach does not see them.
 *
 * Pure and client-safe: the chat panel and the Coach route both call it, so
 * the divider the user sees and the history the model reads cannot differ.
 * Locked by evals/coach-conversation.test.ts.
 */

/** A pause this long starts a new conversation. */
export const CONVERSATION_GAP_MS = 6 * 60 * 60 * 1000;

export interface TimedMessage {
  /** Epoch milliseconds. Missing on messages from clients before this fix. */
  ts?: number;
}

/**
 * Index of the first message in the current conversation (messages.length
 * when none of them is in it). Messages are in reading order.
 */
export function conversationStartIndex(
  messages: ReadonlyArray<TimedMessage>,
  opts: { now: number; startedAt?: number | null },
): number {
  const { now } = opts;
  const startedAt = opts.startedAt ?? null;
  const timed = messages.some((m) => typeof m.ts === "number");
  // A client too old to send times: keep today's behavior rather than guess.
  if (!timed) return 0;
  // The whole chat has gone quiet: the next question starts fresh.
  const last = messages[messages.length - 1]?.ts;
  if (typeof last === "number" && now - last >= CONVERSATION_GAP_MS) return messages.length;
  let start = 0;
  for (let i = 0; i < messages.length; i++) {
    const ts = messages[i].ts;
    // An untimed message among timed ones predates the fix: not this conversation.
    if (typeof ts !== "number") {
      start = i + 1;
      continue;
    }
    if (startedAt != null && ts < startedAt) {
      start = i + 1;
      continue;
    }
    const prev = i > 0 ? messages[i - 1].ts : undefined;
    if (typeof prev === "number" && ts - prev >= CONVERSATION_GAP_MS) start = i;
  }
  return start;
}

/** The messages of the current conversation, oldest first. */
export function currentConversation<T extends TimedMessage>(
  messages: ReadonlyArray<T>,
  opts: { now: number; startedAt?: number | null },
): T[] {
  return messages.slice(conversationStartIndex(messages, opts));
}
