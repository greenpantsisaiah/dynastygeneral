"use client";

import { useEffect, useRef, useState } from "react";
import {
  TradeIncomingResult,
  TradeOutboundResult,
} from "@/components/decision/result-card";
import type {
  TradeIncomingOutput,
  TradeOutboundOutput,
} from "@/lib/engine/schemas";
import { readDeclared } from "@/lib/strategy/declared";
import { AssetTokenInput } from "@/components/league/asset-token-input";
import {
  PaywallModal,
  readPaywallReason,
  type PaywallReason,
} from "@/components/billing/paywall-modal";
import { track } from "@/lib/analytics";
import {
  TradeScreenshotImport,
  type ScreenshotTrade,
} from "@/components/league/trade-screenshot-import";
import { friendlyFetchError } from "@/lib/http/fetch-error";

type ApiResponse =
  | {
      ok: true;
      mode: "incoming";
      engine_mode: "live" | "stub";
      team_display: string | null;
      output: TradeIncomingOutput;
      latencyMs: number;
      tokens?: { input: number; output: number; cache_read?: number };
    }
  | {
      ok: true;
      mode: "outbound";
      engine_mode: "live" | "stub";
      team_display: string | null;
      output: TradeOutboundOutput;
      latencyMs: number;
      tokens?: { input: number; output: number; cache_read?: number };
    }
  | { ok: false; error: string };

type EngineMode = "incoming" | "outbound";

export function TradeForm({
  leagueId,
  sleeperUsername,
  mode,
  prefill,
  managers = [],
}: {
  leagueId: string;
  sleeperUsername?: string;
  mode: EngineMode;
  /** The league's other managers ("Team (handle)") for the "Who's offering" picker. */
  managers?: string[];
  /** From a /home trade card: the opening offer to check (comma-separated). */
  prefill?: { send: string; receive: string; manager: string };
}) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ApiResponse | null>(null);
  const [lastInput, setLastInput] = useState<Record<string, unknown> | null>(null);
  const [paywall, setPaywall] = useState<PaywallReason | null>(null);
  // Screenshot import fills the incoming fields. `version` remounts the
  // token inputs so they pick up the new initial values (still editable).
  const [shot, setShot] = useState<(ScreenshotTrade & { version: number }) | null>(null);
  const [submitAfterFill, setSubmitAfterFill] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  function onScreenshotApply(trade: ScreenshotTrade, evaluate: boolean) {
    setShot((prev) => ({ ...trade, version: (prev?.version ?? 0) + 1 }));
    setResult(null);
    setSubmitAfterFill(evaluate);
    track({ event: "trade_screenshot_imported", league_id: leagueId, evaluate });
  }

  // A screenshot import wins over the /home card prefill once it lands.
  const fill = shot
    ? {
        send: shot.you_send.join(", "),
        receive: shot.you_receive.join(", "),
        manager: shot.other_manager ?? "",
        version: shot.version,
      }
    : prefill
      ? { ...prefill, version: 0 }
      : null;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setResult(null);

    const fd = new FormData(e.currentTarget);
    const body =
      mode === "incoming"
        ? buildIncoming(fd, leagueId, sleeperUsername)
        : buildOutbound(fd, leagueId, sleeperUsername);
    setLastInput(body as unknown as Record<string, unknown>);

    if (mode === "incoming") {
      const inc = body as { you_send: string[]; you_receive: string[] };
      if (inc.you_send.length === 0 || inc.you_receive.length === 0) {
        setResult({ ok: false, error: "Add at least one asset to both sides of the trade." });
        setLoading(false);
        return;
      }
    }

    try {
      const res = await fetch("/api/decisions/trade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const reason = await readPaywallReason(res);
      if (reason) {
        setPaywall({ ...reason, nextPath: window.location.pathname });
        return;
      }
      if (!res.ok) {
        if (res.status === 429) {
          setResult({ ok: false, error: "Too many requests. Wait a moment and try again." });
          return;
        }
        const errBody = await res.json().catch(() => null);
        setResult({ ok: false, error: errBody?.error ?? "Something went wrong. Refresh and try again." });
        return;
      }
      const json = (await res.json()) as ApiResponse;
      setResult(json);
      if (json.ok) {
        if (json.mode === "incoming") {
          track({
            event: "trade_evaluated",
            league_id: leagueId,
            verdict: json.output.action as
              | "accept"
              | "counter"
              | "decline"
              | "wait"
              | undefined,
          });
        } else {
          track({
            event: "trade_attack_built",
            league_id: leagueId,
            target_type:
              (body as { target_kind?: "player" | "manager" | "pick" }).target_kind ??
              "player",
          });
        }
      }
    } catch (err) {
      setResult({
        ok: false,
        error:
          friendlyFetchError(err, { action: "the engine's answer", retry: "retry in a moment." }),
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-10 space-y-8">
      <PaywallModal reason={paywall} onClose={() => setPaywall(null)} />
      {mode === "incoming" && (
        <TradeScreenshotImport
          leagueId={leagueId}
          sleeperUsername={sleeperUsername}
          onApply={onScreenshotApply}
        />
      )}
      <form ref={formRef} onSubmit={onSubmit} className="grid gap-4">
        {mode === "incoming" && shot && (shot.left_out.length > 0 || shot.checks.length > 0) && (
          <div
            role="status"
            className="grid gap-2 rounded-md border border-warning/50 bg-warning/5 px-4 py-3 text-sm text-foreground"
          >
            {shot.left_out.length > 0 && (
              <div>
                <p className="font-medium">Not added from the screenshot:</p>
                <ul className="mt-1 space-y-0.5 text-xs text-muted">
                  {shot.left_out.map((x, i) => (
                    <li key={i}>
                      &ldquo;{x.read_as}&rdquo;: type the player or pick you meant in{" "}
                      {x.side === "send" ? "You send" : "You receive"}.
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {shot.checks.length > 0 && (
              <div>
                <p className="font-medium">Check before evaluating:</p>
                <ul className="mt-1 space-y-0.5 text-xs text-muted">
                  {shot.checks.map((c, i) => (
                    <li key={i}>
                      {c.side === "send" ? "You send" : "You receive"}: {c.note}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        {mode === "incoming" ? (
          <IncomingFields
            fill={fill}
            managers={managers}
            onMounted={() => {
              if (submitAfterFill) {
                setSubmitAfterFill(false);
                formRef.current?.requestSubmit();
              }
            }}
          />
        ) : (
          <OutboundFields />
        )}
        <div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-11 items-center justify-center rounded-md bg-accent px-6 text-sm font-semibold text-black transition hover:brightness-110 disabled:opacity-60"
          >
            {loading
              ? mode === "incoming"
                ? "Reading the offer…"
                : "Building the attack…"
              : mode === "incoming"
                ? "Evaluate offer"
                : "Build attack"}
          </button>
        </div>
      </form>

      {result?.ok && result.mode === "incoming" && (
        <MetaWrap result={result}>
          <TradeIncomingResult
            result={result.output}
            mode={result.engine_mode}
            shareContext={{
              leagueId,
              input: lastInput,
              teamDisplay: result.team_display,
            }}
          />
        </MetaWrap>
      )}
      {result?.ok && result.mode === "outbound" && (
        <MetaWrap result={result}>
          <TradeOutboundResult
            result={result.output}
            mode={result.engine_mode}
            shareContext={{
              leagueId,
              input: lastInput,
              teamDisplay: result.team_display,
            }}
          />
        </MetaWrap>
      )}

      {result && !result.ok && (
        <div className="rounded-md border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-foreground">
          {result.error}
        </div>
      )}
    </div>
  );
}

function MetaWrap({
  result,
  children,
}: {
  result: {
    latencyMs: number;
    tokens?: { input: number; output: number; cache_read?: number };
  };
  children: React.ReactNode;
}) {
  return (
    <div>
      {children}
      <div className="mt-3 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-2">
        {result.latencyMs}ms
        {result.tokens
          ? ` · ${result.tokens.input}→${result.tokens.output} tokens${
              result.tokens.cache_read ? ` · cache ${result.tokens.cache_read}` : ""
            }`
          : ""}
      </div>
    </div>
  );
}

function IncomingFields({
  fill,
  managers,
  onMounted,
}: {
  fill: { send: string; receive: string; manager: string; version: number } | null;
  managers: string[];
  onMounted: () => void;
}) {
  const v = fill?.version ?? 0;
  // Fires after the remounted inputs hold the screenshot's values, so a
  // "Looks right. Evaluate" submit reads the filled form.
  useEffect(() => {
    if (v > 0) onMounted();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v]);
  return (
    <>
      <Field label="You send (your assets going out)">
        <AssetTokenInput
          key={`send-${v}`}
          initialValue={fill?.send ?? ""}
          name="you_send"
          required
          placeholder="Type a player or pick. Add multiple. e.g. Jalen Hurts, 2027 2nd"
        />
      </Field>
      <Field label="You receive (their assets coming to you)">
        <AssetTokenInput
          key={`receive-${v}`}
          initialValue={fill?.receive ?? ""}
          name="you_receive"
          required
          placeholder="Type a player or pick. Add multiple. e.g. Malik Nabers, 2026 4th"
        />
      </Field>
      <Field label="Who's offering (optional, powers the opponent read)">
        <input
          key={`manager-${v}`}
          name="other_manager"
          list={managers.length > 0 ? "trade-managers" : undefined}
          autoComplete="off"
          defaultValue={fill?.manager ?? ""}
          placeholder={managers.length > 0 ? "Pick a manager or type a name" : "Their team or Sleeper name"}
          className={inputCls}
        />
        {managers.length > 0 && (
          <datalist id="trade-managers">
            {managers.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        )}
      </Field>
      <Field label="Context (optional: urgency, competing offers, history)">
        <textarea
          name="notes"
          rows={3}
          placeholder="They've offered me Nabers twice this month. I'm 0-3 and need win-now production."
          className={`${inputCls} resize-none`}
        />
      </Field>
    </>
  );
}

function OutboundFields() {
  return (
    <>
      <Field label="Target type">
        <select name="target_kind" defaultValue="player" className={inputCls}>
          <option value="player">Specific player (you know who you want)</option>
          <option value="manager">Specific manager / team (you want to raid their roster)</option>
          <option value="pick">Specific pick (current draft pick or future round)</option>
        </select>
      </Field>
      <Field label="Target name">
        <input
          name="target_name"
          required
          placeholder="Player: Malik Nabers · Manager: EO386 · Pick: 3.6 or 2027 1st"
          className={inputCls}
        />
      </Field>
      <Field label="Willing to move (optional: who you're prepared to part with)">
        <AssetTokenInput
          name="willing_to_move"
          placeholder="Type a player or pick. Add multiple. e.g. Jalen Hurts, 2027 1st"
        />
      </Field>
      <Field label="Context (optional: their needs, recent moves, urgency)">
        <textarea
          name="notes"
          rows={3}
          placeholder="They just lost their starting RB to injury. I have RB depth. They're 1-2 and clearly tilted."
          className={`${inputCls} resize-none`}
        />
      </Field>
    </>
  );
}

function buildIncoming(
  fd: FormData,
  leagueId: string,
  username?: string,
) {
  return {
    mode: "incoming" as const,
    league_id: leagueId,
    sleeper_username: username || null,
    you_send: splitLines(String(fd.get("you_send") ?? "")),
    you_receive: splitLines(String(fd.get("you_receive") ?? "")),
    other_manager: String(fd.get("other_manager") ?? "").trim() || null,
    notes: String(fd.get("notes") ?? "").trim() || null,
    declared_strategy: readDeclared(leagueId),
  };
}

function buildOutbound(
  fd: FormData,
  leagueId: string,
  username?: string,
) {
  const willingRaw = String(fd.get("willing_to_move") ?? "");
  const willing = splitLines(willingRaw);
  return {
    mode: "outbound" as const,
    league_id: leagueId,
    sleeper_username: username || null,
    target_kind: String(fd.get("target_kind") ?? "player") as "player" | "manager" | "pick",
    target_name: String(fd.get("target_name") ?? "").trim(),
    willing_to_move: willing.length > 0 ? willing : null,
    notes: String(fd.get("notes") ?? "").trim() || null,
    declared_strategy: readDeclared(leagueId),
  };
}

function splitLines(raw: string): string[] {
  return raw
    .split(/\r?\n|,/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const inputCls =
  "w-full rounded-md border border-border-strong bg-surface px-3 py-2 text-sm text-foreground outline-none focus:border-accent";

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="grid gap-1.5">
      <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-2">
        {label}
      </span>
      {children}
    </label>
  );
}
