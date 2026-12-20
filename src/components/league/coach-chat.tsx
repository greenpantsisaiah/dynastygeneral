"use client";

/**
 * Coach chat. Two variants:
 *
 *   variant="page"  - full-page /coach experience. Big centered layout,
 *                     quick-prompt grid, roomy input.
 *   variant="panel" - hub sidebar. Sticky column, context chip at top,
 *                     compact single-column quick prompts, dense form.
 *
 * History + context + API endpoint are identical between variants.
 * Only layout changes.
 *
 * Panel variant listens for a window event "coach:seed" with detail
 * `{ prompt: string }` so hub panels (Strategic Forks, Characterizations)
 * can deep-link a question into the coach input with one click.
 * Example from a fork card: dispatch coach:seed with
 * "Compare Trey Benson vs Tony Pollard for my pick."
 */

import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  PaywallModal,
  readPaywallReason,
  type PaywallReason,
} from "@/components/billing/paywall-modal";
import { UsageChip } from "@/components/billing/usage-meter";
import { track } from "@/lib/analytics";
import { friendlyFetchError, isNetworkError, isTimeoutError } from "@/lib/http/fetch-error";
import { COACH_CLIENT_TIMEOUT_MS } from "@/lib/coach/time-budget";
import { conversationStartIndex } from "@/lib/coach/conversation";
import { getActivePlayCommitments } from "@/lib/plays-storage";

type Role = "user" | "assistant";
type ChatMessage = { role: Role; content: string; ts: number };

const MAX_HISTORY = 30;

const QUICK_PROMPTS = [
  "Compare my next-pick options. Which one should I take and why?",
  "Should I trade up from my next slot? Who would I approach and with what offer?",
  "Someone put a pick on the block. Should I bid, and what's a fair offer?",
  "Who in the league has a need that lines up with what I have to offer?",
  "Is my strategy still on track? What should I be doing differently?",
];


// Build the active_plays payload for the Coach request, dropping any
// malformed commitment and capping the count to match the server. The
// server already salvages auxiliary context per-entry; this is the
// device-side half so a corrupt localStorage play never even leaves the
// browser. Founder report 2026-05-24: a malformed committed play in
// mobile localStorage 400'd every Coach turn while desktop was clean.
const ACTIVE_PLAYS_MAX = 10;

function buildActivePlaysPayload(leagueId: string) {
  const raw = getActivePlayCommitments(leagueId) as unknown as Array<{
    archetype?: unknown;
    play_name?: unknown;
    primary_player?: { name?: unknown; position?: unknown } | null;
    followthrough_description?: unknown;
    followthrough_targets?: Array<{ name?: unknown }> | null;
  }>;
  const out: Array<{
    archetype: string;
    play_name: string;
    primary_player_name: string;
    primary_player_position: string;
    followthrough_description: string;
    followthrough_target_names: string[];
  }> = [];
  for (const c of raw) {
    const name = c?.primary_player?.name;
    const position = c?.primary_player?.position;
    if (
      typeof c?.archetype !== "string" ||
      typeof c?.play_name !== "string" ||
      typeof name !== "string" ||
      typeof position !== "string" ||
      typeof c?.followthrough_description !== "string"
    ) {
      continue;
    }
    const targets = Array.isArray(c?.followthrough_targets)
      ? c.followthrough_targets
          .map((t) => t?.name)
          .filter((n): n is string => typeof n === "string")
      : [];
    out.push({
      archetype: c.archetype,
      play_name: c.play_name,
      primary_player_name: name,
      primary_player_position: position,
      followthrough_description: c.followthrough_description,
      followthrough_target_names: targets,
    });
    if (out.length >= ACTIVE_PLAYS_MAX) break;
  }
  return out;
}

function storageKey(leagueId: string): string {
  return `dc:coach-chat:${leagueId}`;
}

function conversationKey(leagueId: string): string {
  return `dc:coach-conversation-start:${leagueId}`;
}

/** When the user last tapped "New conversation" in this league (epoch ms), or null. */
function readConversationStart(leagueId: string): number | null {
  if (typeof window === "undefined") return null;
  const n = Number(window.localStorage.getItem(conversationKey(leagueId)));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function draftKey(leagueId: string): string {
  return `dc:coach-draft:${leagueId}`;
}

function readHistory(leagueId: string): ChatMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(storageKey(leagueId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as ChatMessage[];
  } catch {
    return [];
  }
}

function writeHistory(leagueId: string, msgs: ChatMessage[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(leagueId), JSON.stringify(msgs));
    window.dispatchEvent(
      new StorageEvent("storage", { key: storageKey(leagueId) }),
    );
  } catch {
    // ignore
  }
}

const SSR_EMPTY: ChatMessage[] = [];

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (e: StorageEvent) => {
    if (e.key && e.key.startsWith("dc:coach-chat:")) callback();
  };
  window.addEventListener("storage", handler);
  return () => window.removeEventListener("storage", handler);
}

type CacheEntry = { raw: string | null; parsed: ChatMessage[] };
const historyCache = new Map<string, CacheEntry>();

function getCachedHistory(leagueId: string): ChatMessage[] {
  if (typeof window === "undefined") return SSR_EMPTY;
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(storageKey(leagueId));
  } catch {
    return SSR_EMPTY;
  }
  const cached = historyCache.get(leagueId);
  if (cached && cached.raw === raw) return cached.parsed;
  const parsed = readHistory(leagueId);
  historyCache.set(leagueId, { raw, parsed });
  return parsed;
}

/** Tallest the Coach input grows before it scrolls, in % of the screen height. */
export const COACH_INPUT_MAX_VH = 45;

export type CoachContext = {
  leagueName?: string;
  myPickLabel?: string | null;
  picksUntilMe?: number | null;
  lean?: string | null;
};

export type CoachVariant = "page" | "panel";

export function CoachChat({
  leagueId,
  username,
  displayName,
  variant = "page",
  context,
  initialPrompt,
  seasonPrompts = null,
}: {
  leagueId: string;
  username: string;
  displayName: string;
  variant?: CoachVariant;
  context?: CoachContext;
  /** Prefills the input when arriving from a card ("Talk it through"). A
   * saved unsent draft wins, so the user's own words are never replaced. */
  initialPrompt?: string;
  /** In-season quick prompts (`seasonQuickPrompts`), replacing the draft
   * ones. null keeps the draft prompts. */
  seasonPrompts?: string[] | null;
}) {
  const quickPrompts = seasonPrompts ?? QUICK_PROMPTS;
  // Where the current conversation starts (conversation.ts): Coach does not
  // see the messages above the divider. Same rule the route applies.
  const [conversationStartedAt, setConversationStartedAt] = useState<number | null>(null);
  useEffect(() => {
    setConversationStartedAt(readConversationStart(leagueId));
  }, [leagueId]);
  function newConversation() {
    const now = Date.now();
    try {
      window.localStorage.setItem(conversationKey(leagueId), String(now));
    } catch {
      // Storage full or blocked: the divider still shows for this visit.
    }
    setConversationStartedAt(now);
  }
  const history = useSyncExternalStore(
    subscribe,
    useCallback(() => getCachedHistory(leagueId), [leagueId]),
    () => SSR_EMPTY,
  );

  // In-progress draft. Persisted to localStorage on change so it
  // survives a sign-in roundtrip, an accidental tab close, or any
  // modal interruption (which post-paywall-lockdown shouldn't happen
  // anyway, but defense in depth). Founder report 2026-04-24:
  // "I just got failed... lost my long question." Question text is
  // the user's WORK; never lose it.
  const [draft, setDraft] = useState("");
  const [pendingBeat, setPendingBeat] = useState<CompanionBeatSeed | null>(
    null,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [capHit, setCapHit] = useState<{
    label: string;
    message: string;
    used: number;
    cap: number;
    dayPassAvailable: boolean;
  } | null>(null);
  const [paywall, setPaywall] = useState<PaywallReason | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  // The input grows with its text, up to COACH_INPUT_MAX_VH of the screen,
  // then scrolls. A prefilled prompt (an email's "Talk it through" link) is
  // fully visible and editable on a phone (Isaiah, 2026-12-03: a fixed
  // three-row box on iOS showed half the prompt and could not be scrolled
  // or resized, so he could not edit it). Locked by evals/coach-input-mobile.test.ts.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const max = Math.round(window.innerHeight * (COACH_INPUT_MAX_VH / 100));
    el.style.height = `${Math.min(el.scrollHeight + 2, max)}px`;
    el.style.overflowY = el.scrollHeight + 2 > max ? "auto" : "hidden";
  }, [draft]);

  // Restore any in-progress draft from a prior session on mount.
  // Per-league key so questions don't bleed across leagues.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem(draftKey(leagueId));
      if (saved && saved.length > 0) setDraft(saved);
      else if (initialPrompt) setDraft(initialPrompt);
    } catch {
      // ignore (private mode, quota, etc.)
      if (initialPrompt) setDraft(initialPrompt);
    }
  }, [leagueId, initialPrompt]);

  // Save draft on change. setItem is cheap; debouncing isn't worth
  // the complexity for textarea-keystroke rates.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (draft.length > 0) {
        window.localStorage.setItem(draftKey(leagueId), draft);
      } else {
        window.localStorage.removeItem(draftKey(leagueId));
      }
    } catch {
      // ignore
    }
  }, [draft, leagueId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [history.length, pending]);

  // Server-side history hydration. Pro users get cross-device chat
  // continuity: on mount, fetch /api/coach/[leagueId]/history. If the
  // server has more or different messages than localStorage, merge by
  // timestamp (server is canonical when ts ties). Anonymous + free
  // users see an empty server response and keep localStorage-only.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/coach/${leagueId}/history`);
        if (!res.ok) return;
        const { messages } = (await res.json()) as {
          messages: Array<{ role: Role; content: string; ts: number }>;
        };
        if (cancelled || messages.length === 0) return;
        const local = readHistory(leagueId);
        // Merge by ts; dedup identical (role, content, ts).
        const seen = new Set<string>();
        const merged = [...messages, ...local]
          .sort((a, b) => a.ts - b.ts)
          .filter((m) => {
            const key = `${m.role}:${m.ts}:${m.content.slice(0, 64)}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          })
          .slice(-MAX_HISTORY);
        if (merged.length !== local.length) {
          writeHistory(leagueId, merged);
        }
      } catch {
        // Silent fallback; localStorage continues to work.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [leagueId]);

  // Seed-question bridge. Hub panels dispatch `coach:seed` events with a
  // pre-filled prompt so tapping a Strategic Fork card drops "Compare
  // these candidates" into the input without the user typing. Only
  // active in panel variant to avoid duplicated handlers when both
  // instances are mounted (the /coach page doesn't need this).
  useEffect(() => {
    if (variant !== "panel") return;
    const handler = (e: Event) => {
      const detail = (
        e as CustomEvent<{ prompt?: string; companion_beat?: CompanionBeatSeed }>
      ).detail;
      if (!detail?.prompt) return;
      setDraft(detail.prompt);
      setPendingBeat(detail.companion_beat ?? null);
      // Scroll into the input and focus it
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
        textareaRef.current?.scrollIntoView({
          block: "nearest",
          behavior: "smooth",
        });
      });
    };
    window.addEventListener("coach:seed", handler);
    return () => window.removeEventListener("coach:seed", handler);
  }, [variant]);

  const send = useCallback(
    async (text: string) => {
      const message = text.trim();
      if (!message || pending) return;
      setError(null);
      const newUserMsg: ChatMessage = {
        role: "user",
        content: message,
        ts: Date.now(),
      };
      const updated = [...history, newUserMsg].slice(-MAX_HISTORY);
      writeHistory(leagueId, updated);
      // Optimistic clear so the user sees their message land in the
      // history; we restore the draft if anything fails (auth, rate
      // limit, network) so they don't lose their typed prompt across
      // a sign-in roundtrip. Founder mobile bug 2026-04-26: typed a
      // long question, got bounced to /login, came back to empty
      // input. Question text is the user's WORK; never lose it.
      const restoreDraft = () => {
        setDraft(message);
      };
      setDraft("");
      setPendingBeat(null);
      setPending(true);
      const sentAt = Date.now();
      // Give up when the server can no longer be working on it (its 60 s
      // limit plus network), with a sentence that says so, never a spinner.
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), COACH_CLIENT_TIMEOUT_MS);
      try {
        const url = new URL(
          `/api/coach/${leagueId}`,
          window.location.origin,
        );
        url.searchParams.set("username", username);
        const res = await fetch(url.toString(), {
          method: "POST",
          signal: controller.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            history: updated.slice(0, -1).map((m) => ({
              role: m.role,
              content: m.content,
              ts: m.ts,
            })),
            conversation_started_at: conversationStartedAt ?? undefined,
            message,
            active_plays: buildActivePlaysPayload(leagueId),
            companion_beat: pendingBeat ?? undefined,
          }),
        });
        const reason = await readPaywallReason(res);
        if (reason) {
          setPaywall({ ...reason, nextPath: window.location.pathname });
          writeHistory(leagueId, history);
          restoreDraft();
          return;
        }
        if (!res.ok) {
          if (res.status === 429) {
            // Daily cap (server returned structured body) vs short-
            // window rate limit. The cap response includes used/max;
            // surface the inline Day Pass option for break-through
            // instead of a generic "try again" error.
            const body = await res.json().catch(() => null);
            if (body?.error === "daily_cap_reached") {
              setCapHit({
                label: typeof body.cap_label === "string" ? body.cap_label : "Cap reached",
                message: body.message,
                used: body.cap_used,
                cap: body.cap_max,
                dayPassAvailable: Boolean(body.day_pass_available),
              });
              writeHistory(leagueId, history);
              restoreDraft();
              return;
            }
            writeHistory(leagueId, history);
            restoreDraft();
            throw new Error("Too many requests. Wait a moment and try again.");
          }
          // Surface the server's specific reason when it sent one
          // (timeout, model error, message too long) instead of masking
          // every failure as a generic "something went wrong."
          const body = await res.json().catch(() => null);
          writeHistory(leagueId, history);
          restoreDraft();
          throw new Error(
            typeof body?.error === "string" && body.error.trim()
              ? body.error
              : "Something went wrong. Refresh and try again.",
          );
        }
        const data = (await res.json()) as { reply: string };
        const reply: ChatMessage = {
          role: "assistant",
          content: data.reply,
          ts: Date.now(),
        };
        const final = [...updated, reply].slice(-MAX_HISTORY);
        writeHistory(leagueId, final);
        track({
          event: "coach_message_sent",
          league_id: leagueId,
          turn_count: final.filter((m) => m.role === "user").length,
        });
      } catch (err) {
        // The connection dropped or timed out with no response. The server
        // may still have finished and saved the reply (2026-12-11, "Failed to
        // fetch" on a trade question): look for it before calling it a miss.
        if (isNetworkError(err) || isTimeoutError(err)) {
          const recovered = await recoverReply(leagueId, message, sentAt);
          if (recovered) {
            const final = [
              ...updated,
              { role: "assistant" as const, content: recovered, ts: Date.now() },
            ].slice(-MAX_HISTORY);
            writeHistory(leagueId, final);
            setDraft("");
            return;
          }
          writeHistory(leagueId, history);
        }
        // The user's question text is their WORK: it goes back in the box.
        restoreDraft();
        setError(
          friendlyFetchError(err, {
            action: "Coach's answer",
            retry: "your question is still in the box; tap Send again.",
          }),
        );
      } finally {
        window.clearTimeout(timer);
        setPending(false);
      }
    },
    [history, leagueId, pending, pendingBeat, username],
  );

  async function clearChat() {
    if (
      !window.confirm(
        "Clear the conversation history for this league? Pro users: this also wipes the server copy syncing across your devices. Cannot be undone.",
      )
    ) {
      return;
    }
    writeHistory(leagueId, []);
    // Pro users have a server-side mirror; wipe it too. Free /
    // anonymous users get a 401 we silently ignore.
    try {
      await fetch(`/api/coach/${leagueId}/history`, { method: "DELETE" });
    } catch {
      // Best-effort. Local clear already happened.
    }
  }

  const isPanel = variant === "panel";
  const dividerAt = conversationStartIndex(history, {
    now: Date.now(),
    startedAt: conversationStartedAt,
  });

  return (
    <section
      className={
        isPanel
          ? "flex h-full flex-col rounded-lg border border-border-strong bg-surface"
          : "mt-6"
      }
    >
      <PaywallModal reason={paywall} onClose={() => setPaywall(null)} />
      {/* Panel-only sticky header with context chip */}
      {isPanel && (
        <header className="flex items-baseline justify-between gap-2 border-b border-border-soft px-4 py-3">
          <div>
            <div className="flex items-center gap-2">
              <div className="font-mono text-xs uppercase tracking-[0.18em] text-accent">
                Coach
              </div>
              <UsageChip feature="coach" />
            </div>
            {context && (
              <div className="mt-0.5 text-[11px] text-muted-2">
                {[
                  context.leagueName,
                  context.myPickLabel
                    ? `pick ${context.myPickLabel}${
                        context.picksUntilMe != null
                          ? ` · ${context.picksUntilMe} ahead`
                          : ""
                      }`
                    : null,
                  context.lean,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            )}
          </div>
          {history.length > 0 && (
            <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={newConversation}
              className="inline-flex min-h-[44px] items-center px-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2 hover:text-accent"
              title="Start a new conversation. Coach stops reading the messages above."
            >
              New conversation
            </button>
            <button
              type="button"
              onClick={clearChat}
              className="inline-flex min-h-[44px] items-center px-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2 hover:text-danger"
              title="Clear this league's conversation"
            >
              Clear
            </button>
            </div>
          )}
        </header>
      )}

      {/* Quick prompts or conversation */}
      {history.length === 0 ? (
        isPanel ? (
          <div className="flex-1 overflow-y-auto px-4 py-3">
            <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-2">
              Try a quick prompt
            </div>
            {!seasonPrompts && (
              <p className="mt-1 text-xs text-muted">
                Or tap any fork/characterization card to seed a question.
              </p>
            )}
            <div className="mt-3 space-y-2">
              {quickPrompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => send(p)}
                  disabled={pending}
                  className="w-full rounded-md border border-border-soft bg-surface-2 px-3 py-2 text-left text-xs text-foreground transition hover:border-accent/60 hover:bg-accent/5 disabled:opacity-60"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-border-strong bg-surface px-5 py-5">
            <div className="font-mono text-xs uppercase tracking-[0.18em] text-accent">
              Quick prompts
            </div>
            <p className="mt-1 text-sm text-muted">
              Skip the typing. Tap one to seed the conversation.
            </p>
            <div className="mt-3 grid gap-2 md:grid-cols-2">
              {quickPrompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => send(p)}
                  disabled={pending}
                  className="rounded-md border border-border-soft bg-surface-2 px-3 py-2 text-left text-sm text-foreground transition hover:border-accent/60 hover:bg-accent/5 disabled:opacity-60"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        )
      ) : (
        <div
          ref={scrollRef}
          className={
            isPanel
              ? // Mobile/stacked: the aside is auto-height (it only gets a
                // bounded height + sticky at lg+), so without a cap the
                // message list grows with every turn and buries the input
                // far below the fold. Cap it so messages scroll INSIDE the
                // panel and the input stays reachable. At lg+ the bounded
                // sticky column owns the height, so release the cap.
                "max-h-[55vh] flex-1 overflow-y-auto px-3 py-3 lg:max-h-none"
              : "max-h-[60vh] overflow-y-auto rounded-lg border border-border-strong bg-surface px-4 py-4"
          }
        >
          <ul className="space-y-3">
            {history.map((m, i) => (
              <Fragment key={i}>
              {i > 0 && i === dividerAt && (
                <li className="py-1 text-center text-xs text-muted">
                  New conversation. Coach does not read the messages above.
                </li>
              )}
              <li
                className={
                  m.role === "user"
                    ? "flex justify-end"
                    : "flex justify-start"
                }
              >
                <div
                  className={
                    m.role === "user"
                      ? "max-w-[90%] rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-sm text-foreground"
                      : "group max-w-[95%] rounded-lg border border-border-soft bg-surface-2 px-3 py-2 text-sm leading-relaxed text-foreground"
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">
                      {m.role === "user" ? displayName : "Coach"}
                    </div>
                    {m.role === "assistant" && (
                      <CopyButton text={m.content} />
                    )}
                  </div>
                  <div className="mt-1 whitespace-pre-wrap">{m.content}</div>
                </div>
              </li>
              </Fragment>
            ))}
            {history.length > 0 && dividerAt === history.length && !pending && (
              <li className="py-1 text-center text-xs text-muted">
                New conversation. Coach does not read the messages above.
              </li>
            )}
            {pending && (
              <li className="flex justify-start">
                <div className="max-w-[95%] rounded-lg border border-border-soft bg-surface-2 px-3 py-2 text-sm text-muted">
                  <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2">
                    Coach
                  </div>
                  <div className="mt-1 italic">thinking...</div>
                </div>
              </li>
            )}
          </ul>
        </div>
      )}

      {error && (
        <div
          className={
            isPanel
              ? "mx-3 mb-2 rounded-md border border-danger/60 bg-danger/10 px-3 py-2 text-xs text-danger"
              : "mt-3 rounded-md border border-danger/60 bg-danger/10 px-3 py-2 text-xs text-danger"
          }
        >
          {error}
        </div>
      )}

      {capHit && (
        <div
          className={
            isPanel
              ? "mx-3 mb-2 rounded-md border border-warning/60 bg-warning/10 px-3 py-2.5 text-xs text-foreground"
              : "mt-3 rounded-md border border-warning/60 bg-warning/10 px-3 py-2.5 text-xs text-foreground"
          }
        >
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-warning">
            {capHit.label}
          </div>
          <p className="mt-1">{capHit.message}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {capHit.dayPassAvailable && (
              <form
                action="/api/checkout"
                method="POST"
                className="contents"
              >
                <input type="hidden" name="plan" value="day_pass" />
                <button
                  type="submit"
                  className="inline-flex h-8 items-center rounded-md bg-warning px-3 font-mono text-[10px] uppercase tracking-[0.14em] text-black transition hover:brightness-110"
                >
                  Day Pass · 24h unlimited
                </button>
              </form>
            )}
            <a
              href="/pricing"
              className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2 hover:text-accent"
            >
              {capHit.dayPassAvailable ? "or see Pro →" : "See Pro →"}
            </a>
            <button
              type="button"
              onClick={() => setCapHit(null)}
              className="ml-auto font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2 hover:text-foreground"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Input form. Sticky at bottom of panel; below content on page. */}
      <form
        className={
          isPanel
            ? "border-t border-border-soft px-3 py-3"
            : "mt-4"
        }
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <div className={isPanel ? "flex flex-col gap-2" : "flex flex-col gap-2 sm:flex-row"}>
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                send(draft);
              }
            }}
            placeholder={
              isPanel
                ? "Ask anything. ⌘ + Enter to send."
                : "Ask anything: 'Compare Trey Benson vs Jerry Jeudy vs Chris Bell'  ·  'Should I trade Hurts to SparkWoods?'  ·  ⌘ + Enter to send"
            }
            rows={isPanel ? 2 : 3}
            className={
              isPanel
                ? "w-full resize-none rounded-md border border-border-strong bg-surface-2 px-3 py-2 text-base text-foreground placeholder:text-muted-2 focus:border-accent focus:outline-none sm:text-sm"
                : "w-full resize-none sm:flex-1 rounded-md border border-border-strong bg-surface px-3 py-2 text-base text-foreground placeholder:text-muted-2 focus:border-accent focus:outline-none sm:text-sm"
            }
            disabled={pending}
          />
          <button
            type="submit"
            disabled={pending || draft.trim().length === 0}
            className={
              isPanel
                ? "self-end rounded-md border border-accent/60 bg-accent px-4 py-1.5 text-sm font-semibold text-black transition hover:bg-accent/90 disabled:cursor-not-allowed disabled:bg-border-soft disabled:text-muted-2"
                : "self-end rounded-md border border-accent/60 bg-accent px-4 py-2 text-sm font-semibold text-black transition hover:bg-accent/90 disabled:cursor-not-allowed disabled:bg-border-soft disabled:text-muted-2"
            }
          >
            {pending ? "..." : "Send"}
          </button>
        </div>
        {!isPanel && history.length > 0 && (
          <div className="mt-2 flex justify-end gap-4">
            <button
              type="button"
              onClick={newConversation}
              className="inline-flex min-h-[44px] items-center px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-2 hover:text-accent"
              title="Start a new conversation. Coach stops reading the messages above."
            >
              New conversation
            </button>
            <button
              type="button"
              onClick={clearChat}
              className="inline-flex min-h-[44px] items-center px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-muted-2 hover:text-danger"
            >
              Clear conversation
            </button>
          </div>
        )}
        <p
          className={
            isPanel
              ? "mt-2 px-1 font-mono text-[9px] uppercase tracking-[0.14em] text-muted-2"
              : "mt-3 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2"
          }
        >
          Conversations save to your account so you can pick up across
          devices. Delete anytime from{" "}
          <a
            href="/account"
            className="text-muted-2 underline decoration-muted-2/40 hover:text-accent"
          >
            Account settings
          </a>
          .
        </p>
      </form>
    </section>
  );
}

/**
 * Helper used by hub panels to seed the coach input with a prompt.
 * Safe to call anywhere; no-ops if the coach panel isn't mounted.
 */
export function seedCoachPrompt(prompt: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("coach:seed", { detail: { prompt } }),
  );
}

/**
 * A companion beat handed to Coach for the debate handoff (Principle
 * 13). Mirrors the route's companion_beat schema so Coach grounds on
 * the same provenance the companion surfaced.
 */
export type CompanionBeatSeed = {
  kind: string;
  headline: string;
  body?: string;
  source_signal: string;
  source_detail: string;
  chosen?: string;
  alternative?: string;
  ev_delta?: number;
  thesis?: string;
  bet_id?: string;
};

/**
 * Seed the coach input with a prompt AND attach a companion beat to the
 * next request, so Coach engages the exact decision the user clicked
 * "talk it through" on.
 */
export function seedCoachWithBeat(
  prompt: string,
  beat: CompanionBeatSeed,
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("coach:seed", {
      detail: { prompt, companion_beat: beat },
    }),
  );
}

/**
 * Inline copy-to-clipboard button on each assistant message. Lets a
 * user paste a coach take into Sleeper league chat or Slack with one
 * tap. The take itself is the value Dynasty General delivers; making
 * it shareable to leaguemates is a growth lever and a respect signal
 * (the copilot serves the user, not a walled garden).
 */
function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async (e) => {
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // Clipboard API not available; do nothing rather than
          // surface a confusing error.
        }
      }}
      className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-2 transition hover:text-accent"
      title="Copy this take"
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

/**
 * A reply the server saved for this question after the browser lost the
 * connection. Coach writes every signed-in turn to chat_history; the history
 * route returns it. Matches the newest question with this exact text, sent
 * no earlier than a few minutes before this send (server and device clocks
 * differ), followed by an assistant reply.
 */
async function recoverReply(
  leagueId: string,
  message: string,
  sentAt: number,
): Promise<string | null> {
  try {
    const res = await fetch(`/api/coach/${leagueId}/history`, { cache: "no-store" });
    if (!res.ok) return null;
    const { messages } = (await res.json()) as {
      messages: Array<{ role: string; content: string; ts: number }>;
    };
    for (let i = messages.length - 2; i >= 0; i--) {
      const q = messages[i];
      const a = messages[i + 1];
      if (q.role !== "user" || q.content.trim() !== message) continue;
      if (q.ts < sentAt - 5 * 60_000) return null;
      return a?.role === "assistant" && a.content.trim() ? a.content : null;
    }
    return null;
  } catch {
    return null;
  }
}
