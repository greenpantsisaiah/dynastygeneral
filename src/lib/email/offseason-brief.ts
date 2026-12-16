/**
 * The offseason brief (issue #264, slice 1). Once the NFL regular season ends
 * (Sleeper nfl_state season_type "post" or "off"), the Tuesday cron sends this
 * email instead of exiting, so the product does not go silent from mid-January
 * to September.
 *
 * Per league it prints only facts the engine already owns:
 * - how the season ended: final record and place (sortedStandings), and who
 *   won the title (the Sleeper winners bracket's p 1 game);
 * - dynasty and keeper: next season's plan (planName, ranksLine), the next
 *   draft's 1sts this team holds with the slot each projects to by final
 *   record (PlanRead.nextFirsts, projectedDraftSlots), who holds the user's
 *   own 1st, and the veterans to shop while trades are open (eliminatedRead
 *   over offseasonDrops);
 * - redraft and best ball: the result and one line that there is no move
 *   left until the draft. No invented advice.
 *
 * Design note: docs/design/2026-12-14-offseason-brief.md. Out of scope for
 * slice 1: rookie class fit, free agency and NFL Draft events, Game Day.
 */

import { MIN_CARD_VALUE_KEPT, type DeskLeague, type DeskOffseason } from "@/lib/email/trade-desk/model";
import { emailKit, esc, KIND_LABEL } from "@/lib/email/trade-desk/render";
import { eliminatedRead, firstOffseasonMove } from "@/lib/email/trade-desk/eliminated";
import { slotLabel } from "@/lib/players/future-picks";
import { ordinal, planJob } from "@/lib/strategy/posture/plan";
import { ranksLine } from "@/lib/strategy/posture/plan-card";
import { tagEmailLinks } from "@/lib/email/link-source";
import { valuesCreditHtml, VALUES_CREDIT_PLAIN } from "@/lib/attribution/values-credit";
import { countNoun, pluralize } from "@/lib/voice/count-noun";

/**
 * Version of this template. Bump it on ANY change to the rendered email. The
 * send guard treats it like the weekly brief's version: the preview notice
 * (with the Hold button) reaches the admin list before the first broadcast.
 */
export const OFFSEASON_BRIEF_TEMPLATE_VERSION = "2026-12-14.offseason-v1";

/** True for Sleeper season types after the regular season ("post", "off"). "pre" stays dark: no league is set yet. */
export function isOffseasonType(seasonType: string | null | undefined): boolean {
  return seasonType === "post" || seasonType === "off";
}

export interface OffseasonLeagueRead {
  leagueId: string;
  leagueName: string;
  kindLabel: string;
  /** "Finished 0-13, 12th of 12. Tight Cheeks Shop (chris-stidham) won the title." */
  result: string | null;
  /** "Your plan: Tank. Collect picks and young players. You are 12th of 12 in roster value and 1st in picks." */
  plan: string | null;
  /** "Your 2027 1sts by final record: 1.02 to 1.05 (from dbell0971, 3-10) and 1.12 (from Sweat91, 11-2)." */
  picks: string | null;
  /** "Tight Cheeks Shop holds your own 2027 1st, 1.01 by final record." */
  ownPick: string | null;
  /** The move or the hold (eliminatedRead): always present, so every league says what to do. */
  move: string;
  /** For the hero: the read's "when" and drops. */
  when: string | null;
  offseason: DeskOffseason | null;
}

const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** One league's offseason read, sentence by sentence. Pure; the cron and the preview both call it. */
export function offseasonLeagueRead(l: DeskLeague): OffseasonLeagueRead {
  const o = l.offseason ?? null;
  const dynastyLike = l.kind === "dynasty" || l.kind === "keeper";
  let result: string | null = null;
  if (o?.record) {
    const place = o.standing != null ? `, ${ordinal(o.standing)} of ${o.teams}` : "";
    const champ = o.champion ? (o.champion.isMe ? " You won the title." : ` ${o.champion.label} won the title.`) : "";
    result = `Finished ${o.record}${place}.${champ}`;
  } else if (o?.champion) {
    result = o.champion.isMe ? "You won the title." : `${o.champion.label} won the title.`;
  }
  const plan = dynastyLike && l.plan ? `Your plan: ${l.plan.name}. ${planJob(l.plan.category)} ${ranksLine(l.plan)}` : null;
  let picks: string | null = null;
  if (dynastyLike && l.plan && l.plan.nextFirsts.length) {
    const nf = l.plan.nextFirsts;
    const items = nf.map((x) => `${slotLabel(x.slot)} (${x.from ? `from ${x.from}` : "your own"}, ${x.record})`);
    picks = `Your ${nf[0].season} ${pluralize(nf.length, "1st")} by final record: ${list(items)}.`;
  } else if (dynastyLike && l.plan && l.plan.firsts === 0) {
    picks = "You hold no 1st in the next draft.";
  }
  let ownPick: string | null = null;
  if (dynastyLike && o?.ownFirst?.holder) {
    const slot = o.ownFirst.slot ? `, ${slotLabel(o.ownFirst.slot)} by final record` : "";
    ownPick = `${o.ownFirst.holder} holds your own ${o.ownFirst.season} 1st${slot}.`;
  }
  const read = eliminatedRead({
    kind: l.kind,
    drops: o?.drops ?? [],
    tradesOpen: o?.tradesOpen ?? false,
    deadlineWeek: null,
    reopenLabel: null,
    record: o?.record ?? null,
  });
  // With trades open and no veteran over the bar there is nothing to "check again" for:
  // say what the age curve shows and stop (the in-season wording waits on a reopen date).
  const hold = dynastyLike && o && o.tradesOpen && o.drops.length === 0
    ? `Next season starts now. No veteran here is set to lose ${MIN_CARD_VALUE_KEPT} or more value points (of 100) by August, so age gives you no reason to sell this offseason.`
    : read.hold;
  // A league that failed to load still says so, never an invented move.
  const move = o ? hold : (l.note ?? "Could not load this league this week.");
  return { leagueId: l.leagueId, leagueName: l.leagueName, kindLabel: KIND_LABEL[l.kind], result, plan, picks, ownPick, move, when: o ? read.when : null, offseason: o };
}

/** The subject and hero line: lead with picks (the offseason's biggest lever), then the first sell, then the results. */
export function offseasonHeadline(reads: OffseasonLeagueRead[], leagues: DeskLeague[]): string {
  if (leagues.length === 0) return "Connect a Sleeper league to get your offseason read";
  const firsts = leagues.flatMap((l) => (l.plan?.nextFirsts ?? []).map((x) => ({ league: l.leagueName, x })));
  if (firsts.length) {
    const best = [...firsts].sort((a, b) => a.x.slot.lo - b.x.slot.lo)[0];
    const n = firsts.length;
    const where = new Set(firsts.map((f) => f.league)).size;
    return `You hold ${countNoun(n, "first-round pick")} in ${countNoun(where, "league")}; the earliest projects ${slotLabel(best.x.slot)} in ${best.league}`;
  }
  const move = firstOffseasonMove(reads.map((r) => ({ leagueName: r.leagueName, drops: r.offseason?.drops ?? [], when: r.when })));
  if (move) return move.replace(/\.$/, "");
  return `Season over in ${leagues.length === 1 ? "your league" : `all ${leagues.length} of your leagues`}: how each one finished`;
}

const HERO_SUB = (leagues: DeskLeague[]) => {
  const dynasty = leagues.filter((l) => l.kind === "dynasty" || l.kind === "keeper").length;
  if (dynasty === 0) return "Every league you are in resets next year, so this is the season's last brief. Your draft read starts when your league sets its draft.";
  return `Trades are open again in your dynasty and keeper leagues. Until the next draft, this brief tracks your picks, your plan and who to shop, every Tuesday.`;
};

const FOUNDER_ASK = "What do you want from Dynasty General before your rookie draft? Reply now.";

export interface ComposedOffseasonBrief {
  subject: string;
  html: string;
  text: string;
  lint: string[];
  repaired: string[];
  compacted: string[];
  items: never[];
  reads: OffseasonLeagueRead[];
  /** The offseason brief draws no builds map, so there is no map token to save (weekly-brief.ts mapToken). */
  mapToken: null;
}

/** League page link that identifies the reader's roster even when signed out (same shape as the weekly brief). */
function leagueLink(appUrl: string, username: string | null | undefined, leagueId: string): string {
  const base = `${appUrl.replace(/\/$/, "")}/leagues/${leagueId}`;
  return username ? `${base}?username=${encodeURIComponent(username)}` : base;
}

export function composeOffseasonBrief(args: {
  ownerName: string;
  sleeperUsername?: string | null;
  leagues: DeskLeague[];
  appUrl: string;
  unsubscribeUrl: string;
  mailingAddress: string;
  sendDate?: Date;
}): ComposedOffseasonBrief {
  const { C, SANS, MONO, kicker, h, p, card, button } = emailKit;
  // Dynasty and keeper first: they have moves left; the reset leagues follow.
  const order = (l: DeskLeague) => (l.kind === "dynasty" || l.kind === "keeper" ? 0 : 1);
  const leagues = [...args.leagues].sort((a, b) => order(a) - order(b));
  const reads = leagues.map(offseasonLeagueRead);
  const headline = offseasonHeadline(reads, leagues);
  const subject = headline;
  const sub = leagues.length ? HERO_SUB(leagues) : "Connect Sleeper and the brief reads every league you are in.";

  const hero = card(`${kicker([args.ownerName, "Offseason"].filter(Boolean).map(esc).join(" · "))}
${h(esc(headline), 25)}
${p(esc(sub), 15)}${leagues.length === 0 ? `<div style="margin-top:14px;">${button("Connect Sleeper", `${args.appUrl}/connect`)}</div>` : ""}`, C.gold);

  const leagueCards = reads
    .map((r) => {
      const lines = [r.result, r.plan, r.picks, r.ownPick].filter((x): x is string => !!x);
      return card(`${kicker(esc(`${r.kindLabel} · ${r.leagueName}`))}
${lines.map((t, i) => p(esc(t), i === 0 ? 15 : 14, i === 0 ? C.ink : C.ink2, i === 0 ? 8 : 6)).join("")}
${p(`<b style="color:${C.ink};">${esc(r.move)}</b>`, 14, C.ink2, 10)}
<div style="margin-top:14px;">${button(`Open ${esc(r.leagueName)}`, leagueLink(args.appUrl, args.sleeperUsername, r.leagueId))}</div>`);
    })
    .join("");

  const founder = card(`${p(`<b style="color:${C.ink};">${esc(FOUNDER_ASK)}</b>`, 15, C.ink2, 0)}${p("Hit reply. One word is fine. I read every reply myself, and the next brief gets built from them.", 13)}${p("Isaiah, founder", 13, C.mute, 8)}`);
  const method = "Projected slots rank each team's final regular-season record, worst first; your league's real draft order may differ (playoff finish, lottery or points). Age drops come from the same age curve the keep-or-sell read uses.";

  let html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Dynasty General offseason brief</title></head>
<body style="margin:0;padding:0;background-color:${C.bg};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(subject)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.bg};"><tr><td align="center" style="padding:20px 8px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;">
<tr><td style="padding:0 0 14px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.night};border-radius:10px;"><tr><td style="padding:14px 16px;font-family:${MONO};font-size:11px;letter-spacing:.16em;color:${C.gold};font-weight:700;">DYNASTY GENERAL <span style="color:#7E8794;font-weight:400;">· OFFSEASON BRIEF · BETA</span></td></tr></table></td></tr>
${hero}${leagueCards}${founder}
<tr><td style="padding:6px 4px 0;font-family:${SANS};font-size:11px;line-height:1.6;color:${C.mute};">${esc(method)}<br>${valuesCreditHtml(C.mute)}<br>You get this because you have a Dynasty General account. <a href="${esc(args.unsubscribeUrl)}" style="color:${C.mute};">Unsubscribe</a><br>Dynasty General · ${esc(args.mailingAddress)}</td></tr>
</table></td></tr></table></body></html>`;

  const out: string[] = ["DYNASTY GENERAL · OFFSEASON BRIEF · BETA", "", headline, sub, ""];
  if (leagues.length === 0) out.push(`Connect Sleeper: ${args.appUrl}/connect`, "");
  for (const r of reads) {
    out.push(`${r.kindLabel.toUpperCase()} · ${r.leagueName}`);
    for (const t of [r.result, r.plan, r.picks, r.ownPick]) if (t) out.push(t);
    out.push(r.move, `Open ${r.leagueName}: ${leagueLink(args.appUrl, args.sleeperUsername, r.leagueId)}`, "");
  }
  out.push(FOUNDER_ASK, "Hit reply. One word is fine. I read every reply myself, and the next brief gets built from them.", "Isaiah, founder", "");
  out.push(method, VALUES_CREDIT_PLAIN, `Unsubscribe: ${args.unsubscribeUrl}`, `Dynasty General · ${args.mailingAddress}`);
  let text = out.join("\n");

  // Every link into our pages carries src=email_brief (#365).
  html = tagEmailLinks(html, args.appUrl, "email_brief", { html: true });
  text = tagEmailLinks(text, args.appUrl, "email_brief", { html: false });

  return { subject, html, text, lint: lintOffseasonBrief({ html, text, subject, reads, unsubscribeUrl: args.unsubscribeUrl, mailingAddress: args.mailingAddress }), repaired: [], compacted: [], items: [], reads, mapToken: null };
}

/**
 * The offseason brief's content lint. Every reason is unknown to the weekly
 * brief's WARN list, so classifyLint treats each one as BLOCK: a wrong or
 * non-compliant offseason email is held, never sent.
 */
const EM_DASH = String.fromCharCode(0x2014);

export function lintOffseasonBrief(a: { html: string; text: string; subject: string; reads: OffseasonLeagueRead[]; unsubscribeUrl: string; mailingAddress: string }): string[] {
  const out: string[] = [];
  const all = `${a.subject}\n${a.text}`;
  if (all.includes(EM_DASH) || a.html.includes(EM_DASH)) out.push("offseason:em_dash");
  if (/\b(undefined|NaN|null)\b/.test(all)) out.push("offseason:raw_value");
  if (!a.unsubscribeUrl || !a.html.includes("Unsubscribe") || !a.text.includes("Unsubscribe:")) out.push("offseason:no_unsubscribe");
  if (!a.mailingAddress || !a.text.includes(a.mailingAddress)) out.push("offseason:no_mailing_address");
  for (const r of a.reads) if (!r.move.trim()) out.push(`offseason:no_move:${r.leagueId}`);
  // A playing-season word in an offseason email is a stale template, not a fact.
  if (/\b(this week's|lineup|waiver claim|game day)\b/i.test(a.text)) out.push("offseason:in_season_copy");
  return out;
}
