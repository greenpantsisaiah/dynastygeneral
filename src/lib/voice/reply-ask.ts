/**
 * The founder's sign-off, one line for every email that closes with one
 * (the weekly brief, the welcome email, the offseason brief).
 *
 * Rule (Isaiah 2026-12-18, on the welcome close "Your RB room is 9th of 10 in
 * Europa. Fixing it or riding it out? Reply fix or ride."): "I'm supposed to
 * reply to the email like it's a prompt?" A reply ask reads as homework for a
 * new reader, and it restated a fact the email had already printed. The
 * email's action is its buttons (the move, the lineup, the trade, the
 * trial); the close only says that a reply reaches a person.
 *
 * Earlier rule kept (Isaiah 2026-12-15, "That CTA is weak"): never a feelings
 * question or a survey. Locked by evals/cta-copy.test.ts.
 */

/** The close under every email: replies reach the founder. Not a prompt. */
export const FOUNDER_REPLY = "Questions, or a number that looks wrong? Reply to this email. It comes straight to me.";

/** Phrases a close must never carry: feelings, surveys and reply prompts. */
export const SOFT_ASK_BANNED = [
  "care about",
  "what do you want to know",
  "what do you want from",
  "what would make",
  "what would you want",
  "tell me about",
  "love to hear",
  "how are you feeling",
  "worth reading",
  "reply fix or ride",
  "reply yes or no",
  "reply sell or hold",
  "one word is fine",
] as const;
