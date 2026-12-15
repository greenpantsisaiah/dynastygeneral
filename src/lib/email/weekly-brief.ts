/**
 * Weekly brief email: the Tuesday Trade Desk (approved round 4, 2026-11-25;
 * spec /mnt/project-files/email-redesign/BUILD_SPEC.md PR 1). This file is
 * the one entry the cron, the admin preview and the offline snapshot render
 * call: model, render, lint, in that order.
 *
 * Compliance: every send carries a working unsubscribe link and the
 * mailing address (CAN-SPAM). The cron refuses to send without both, and
 * the content lint fails when either is missing from the rendered email.
 */

import { buildTradeDeskModel, type BriefTier, type DeskLeague } from "@/lib/email/trade-desk/model";
import { COMPACT_STEPS, deskSubject, renderDeskHtml, renderDeskText, esc } from "@/lib/email/trade-desk/render";
import { tagEmailLinks } from "@/lib/email/link-source";
import { MAX_HTML_BYTES, leagueFacts, lintDecisionItems, lintTradeDesk, repeatedSentences, userSuppliedNames, visibleText } from "@/lib/email/trade-desk/lint";
import { classifyLint, dropRepeatedSentences, withoutHiddenPreheader } from "@/lib/email/lint-policy";
import type { WaiverClaim } from "@/lib/email/trade-desk/waivers";
import { mapToken, type MapPayload } from "@/lib/strategy/build/map-image";
import { buildDecisionItems, type DecisionDigest, type DecisionItem } from "@/lib/decisions/items";

/**
 * Version of this template. Bump it on ANY change to the rendered email.
 * The cron broadcasts a version only after its preview notice (Hold
 * button) for that send went to the admin list and nobody held it
 * (src/lib/email/holds.ts), so a new template always reaches Isaiah first.
 */
export const WEEKLY_BRIEF_TEMPLATE_VERSION = "2026-12-13.desk-playoff-odds-eliminated-stash-count-bracket-contending";

export type { BriefTier, DeskLeague };

/**
 * The tier the brief renders as. While the brief_pro_split flag is off
 * (the beta, billing off), everyone gets the full brief: no locked panel,
 * no /pricing link. Coordinator, 2026-11-26: the site says "Free during
 * the beta", so the email must not show a paywall.
 */
export function briefRenderTier(subscriptionTier: BriefTier, proSplitOn: boolean): BriefTier {
  return proSplitOn ? subscriptionTier : "pro";
}

export interface ComposedBrief {
  subject: string;
  html: string;
  text: string;
  /**
   * Content-lint findings after repair (items first, then the email).
   * classifyLint (lint-policy.ts) splits them: only BLOCK findings hold the email.
   */
  lint: string[];
  /** Repeated sentences cut from their later spot before the lint ran again. */
  repaired: string[];
  /**
   * Size steps taken so the email fits under MAX_HTML_BYTES (the plans
   * section shortened). Not a content fault: logged without opening an incident.
   */
  compacted: string[];
  /** The shared decision items and digest the email was written from (/home reads the same). */
  items: DecisionItem[];
  digest: DecisionDigest;
  /** The "Worth claiming" set this email names (the same claims the brief saves for /home and Game Day). */
  claims: WaiverClaim[];
  /**
   * Size fallback step 5 only: the map payload the email's short link names. The send saves it under the
   * token (mapTokenRow) BEFORE sending, so the link opens the map for a signed-out reader (#534).
   */
  mapToken: { token: string; payload: MapPayload } | null;
}

export function composeWeeklyBrief(args: {
  ownerName: string;
  /** The reader's Sleeper username, carried on every league link. */
  sleeperUsername?: string | null;
  tier: BriefTier;
  leagues: DeskLeague[];
  resultsWeek: number;
  nflWeek: number;
  /** nfl_state.season_start_date, so deadlines print as a day and time. */
  seasonStartDate?: string | null;
  /** nfl_state.season, for the item ids. Defaults to the send date's year. */
  season?: string;
  appUrl: string;
  unsubscribeUrl: string;
  mailingAddress: string;
  sendDate?: Date;
  /** Every league id the user is in; defaults to the leagues passed. */
  expectedLeagueIds?: string[];
  /** Preview: list lint failures at the top of the email instead of hiding them. */
  preview?: boolean;
}): ComposedBrief {
  const model = buildTradeDeskModel({
    ownerName: args.ownerName,
    sleeperUsername: args.sleeperUsername,
    tier: args.tier,
    resultsWeek: args.resultsWeek,
    leagues: args.leagues,
    seasonStartDate: args.seasonStartDate,
    now: args.sendDate,
  });
  const sendDate = args.sendDate ?? new Date();
  const season = args.season ?? String(sendDate.getUTCFullYear());
  const r = {
    model,
    appUrl: args.appUrl,
    unsubscribeUrl: args.unsubscribeUrl,
    mailingAddress: args.mailingAddress,
    sendDate,
    season,
  };
  const subject = deskSubject(model);
  // Every link into our pages carries src=email_brief (#365, tagEmailLinks).
  // Tagged before the size check, so the size measured is the size sent.
  const tagHtml = (h: string) => tagEmailLinks(h, args.appUrl, "email_brief", { html: true });
  const tagText = (t: string) => tagEmailLinks(t, args.appUrl, "email_brief", { html: false });
  let html = tagHtml(renderDeskHtml(r));
  let text = tagText(renderDeskText(r));
  // Size fallback: Gmail clips past ~102 KB, so the lint holds an email over
  // MAX_HTML_BYTES. Before that hold, shorten step by step (COMPACT_STEPS:
  // the plans section, then quiet week rows, then the map payload) so a
  // reader with many leagues still gets the brief (2026-12-08: a 24-league
  // reader rendered 132 KB, then 98 KB with only the plans shortened, #529).
  // An email under the limit renders exactly as before.
  const compacted: string[] = [];
  let mapTokenSaved: ComposedBrief["mapToken"] = null;
  for (const step of COMPACT_STEPS) {
    if (Buffer.byteLength(html, "utf8") <= MAX_HTML_BYTES) break;
    if (step.level <= 2 && !model.plans) continue;
    if (step.level >= 4 && !model.builds) continue;
    // Step 5 swaps the map payload for a short stored token; no signing secret, no token (the link then carries no payload).
    if (step.level === 5 && model.builds) {
      const token = mapToken(model.builds.map);
      mapTokenSaved = token ? { token, payload: model.builds.map } : null;
    }
    const withToken = { ...r, compact: step.level, mapToken: mapTokenSaved?.token ?? null };
    html = tagHtml(renderDeskHtml(withToken));
    text = tagText(renderDeskText(withToken));
    compacted.push(step.reason);
  }
  const { items, digest } = buildDecisionItems({ model, season });
  // Which leagues print each sentence: a fact true in two leagues is kept in both (2026-12-08, #539 to #543).
  const facts = leagueFacts(model, items.filter((i) => i.delivery.emailed), userSuppliedNames(model));
  const runLint = () => [...lintDecisionItems(items, userSuppliedNames(model)), ...lintTradeDesk({
    model,
    html,
    text,
    subject,
    nflWeek: args.nflWeek,
    expectedLeagueIds: args.expectedLeagueIds ?? args.leagues.map((l) => l.leagueId),
    unsubscribeUrl: args.unsubscribeUrl,
    mailingAddress: args.mailingAddress,
    facts,
  })];
  let lint = runLint();
  // A sentence that renders twice is cut from its later spot, then the lint
  // runs again (2026-12-02: one repeated line held 15 whole briefs).
  let repaired: string[] = [];
  // The hidden inbox preheader repeats the subject on purpose and comes
  // first in the HTML, so it never counts: cutting the "later" copy there
  // would empty the visible hero instead (reviewer, PR #345).
  const dups = repeatedSentences(visibleText(withoutHiddenPreheader(html)), facts);
  if (dups.length) {
    const fixed = dropRepeatedSentences(html, text, dups);
    if (fixed.removed.length) {
      html = fixed.html;
      text = fixed.text;
      repaired = fixed.removed;
      lint = runLint();
    }
  }
  // A preview built before the week is final shows last week's results (the
  // Monday preview read Week 12 while Tuesday's send reads Week 13; Isaiah,
  // 2026-12-07, read the Week 12 numbers as this weekend's and they looked
  // wrong). Say which week it shows, above everything, so it cannot be misread.
  const staleNote = previewWeekNote({ preview: !!args.preview, resultsWeek: args.resultsWeek, nflWeek: args.nflWeek, hasLeagues: args.leagues.length > 0 });
  if (staleNote) {
    html = html.replace(/<body([^>]*)>/, `<body$1><div style="background-color:#FFF4D6;color:#7A4B00;font:600 13px/1.5 sans-serif;padding:12px 16px;">${esc(staleNote)}</div>`);
    text = `${staleNote}\n\n${text}`;
  }
  if (args.preview && (lint.length > 0 || compacted.length > 0)) {
    const { block, warn } = classifyLint(lint);
    const lines = [...block.map((l) => `Holds this email: ${l}`), ...warn.map((l) => `Sends anyway, flagged: ${l}`), ...repaired.map((l) => `Removed a repeat: ${l}`), ...compacted.map((l) => `Shortened to fit: ${l}`)];
    const banner = `<div style="background-color:#FBE8E3;color:#AE3823;font:13px/1.5 sans-serif;padding:12px 16px;">Preview only. The content check found:<br>${lines.map(esc).join("<br>")}</div>`;
    html = html.replace(/<body([^>]*)>/, `<body$1>${banner}`);
    text = `PREVIEW ONLY. The content check found:\n${lines.map((l) => `- ${l}`).join("\n")}\n\n${text}`;
  }
  return { subject, html, text, lint, repaired, compacted, items, digest, claims: model.claims ?? [], mapToken: mapTokenSaved };
}

/**
 * The preview's results week against the week the send will read. The send
 * (Tuesday morning) reads `nflWeek` once its games are final
 * (lastCompletedWeek); a preview built earlier reads the week before. Null
 * when they match or this is not a preview.
 */
export function previewWeekNote(a: { preview: boolean; resultsWeek: number; nflWeek: number; hasLeagues: boolean }): string | null {
  if (!a.preview || !a.hasLeagues || a.resultsWeek >= a.nflWeek) return null;
  return `Preview built before Week ${a.nflWeek} is final, so it shows Week ${a.resultsWeek} results. The send recomputes every number from Week ${a.nflWeek} final scores.`;
}
