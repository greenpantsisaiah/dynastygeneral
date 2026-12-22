/**
 * The three voices. Same registered facts, different objectives, so they
 * can disagree in the open (product principle, 2026-11-23: never a bare
 * verdict). Each voice is a POLICY, not a fact: its thresholds are its
 * personality, and its logged track record (prediction ledger) is what
 * tells the user how much to trust it. No voice may cite a number that is
 * not in VoiceFacts.
 *
 * - Moneyball: risk-neutral. Sell when the value you keep by selling now
 *   beats the title odds you give up, priced at `title_worth` value points
 *   per title (the user dial; default below).
 * - Gambler: chases the title. Pushes whenever the title odds are at or
 *   near a fair share, sells only a long shot.
 * - Strategist: plays the multi-year window. Reads how fast the core is
 *   aging; keeps a young core even in a lost season, sells an old core
 *   that is not a real contender.
 *
 * Redraft (horizon "this_season"): rosters reset after the season, so a
 * sale banks nothing. No voice may cite offseason value there; each reads
 * only this season's odds, and the axis runs from "season is over" (split)
 * to "push", never to sell.
 */

import { dropPointsWords, type VerdictHorizon } from "./decay";
import { formatOdds, formatShare, oddsPointsWords, printedPct } from "./format-odds";
import { countNoun } from "@/lib/voice/count-noun";

/**
 * Title odds against an average team's share, compared AS PRINTED. The line
 * prints both numbers, so the words must agree with what the reader sees:
 * "10% against an average team's 10%" is level, never "better than a fair
 * share" (design-qa on #353). Odds print to the nearest 5, the share to the
 * whole percent; compare those two values, not the raw floats.
 */
export function titleVsFair(titlePct: number, teams: number): {
  fair: number;
  ratio: number;
  printedRatio: number;
  standing: "above" | "level" | "below";
} {
  const fair = 1 / Math.max(2, teams);
  const shown = Math.round(printedPct(titlePct) * 100);
  const fairShown = Math.round(fair * 100);
  const standing = shown > fairShown ? "above" : shown === fairShown ? "level" : "below";
  return { fair, ratio: titlePct / fair, printedRatio: fairShown > 0 ? shown / fairShown : 0, standing };
}

export type Stance = "sell" | "lean_sell" | "split" | "lean_push" | "push";
export type VoiceName = "moneyball" | "gambler" | "strategist";

export const STANCE_SCORE: Record<Stance, number> = {
  sell: -2,
  lean_sell: -1,
  split: 0,
  lean_push: 1,
  push: 2,
};

export interface VoiceFacts {
  teams: number;
  title_pct: number;
  playoff_pct: number;
  /** P(title | sell package) minus P(title | hold), as a probability (negative when selling hurts). */
  title_delta: number;
  /** Value points kept by selling before the offseason (sum of package decay). */
  value_kept_by_selling: number;
  /** Who the sale names on the card's own panel ("Jordan Mason and Kalif Raymond"); the Moneyballer line says what it counts. */
  sold?: string;
  /** Value-weighted share of the whole roster's value kept through the offseason. */
  roster_retained_share: number;
  /** "this_season" in redraft. Absent means multi-year (keeper, dynasty). */
  horizon?: VerdictHorizon;
  /** The user's record, "4-7", when known. Used by the redraft lines. */
  record?: string;
  /** A best ball league (season-only, sets its own lineup): the season-only lines name it "best ball", not "redraft". */
  best_ball?: boolean;
}

export interface VoiceRead {
  voice: VoiceName;
  stance: Stance;
  line: string;
}

/** Value points one title is worth to the Moneyball voice. The user dial
 * (lambda in the contend-or-sell rule). INTERNAL_HEURISTIC default: one
 * title is worth one elite player (value 100). */
export const DEFAULT_TITLE_WORTH = 100;

// Clamp the ends so no voice prints "0%" or "100%" (BUILD_SPEC content lint).
// Odds print through the one canonical (#255); shares are definitions.
const pct = (p: number) => formatOdds(p);
const share = (p: number) => formatShare(p);

/**
 * Optional per-card context. With it, every sentence a voice says names
 * the player and the league's own record, so two cards in one email never
 * share a sentence (desk1 review, 2026-11-26: identical analyst lines
 * across leagues read as boilerplate). The stance logic is identical with
 * or without it; only the phrasing changes.
 */
export interface VoiceContext {
  player: string;
  /** "4-7" or "4-7-1". */
  record: string;
}

/** Below this playoff chance the season is over (every voice). */
const SEASON_OVER_PLAYOFF = 0.02;

const seasonOnly = (f: VoiceFacts) => f.horizon === "this_season";
/** What the season-only lines call the league: "redraft" or "best ball". */
const seasonWord = (f: VoiceFacts) => (f.best_ball ? "best ball" : "redraft");

const atRecord = (f: VoiceFacts, ctx?: VoiceContext) => {
  const r = ctx?.record ?? f.record;
  return r ? `At ${r}` : "Right now";
};

export function moneyball(f: VoiceFacts, titleWorth = DEFAULT_TITLE_WORTH, ctx?: VoiceContext): VoiceRead {
  if (seasonOnly(f)) {
    const over = f.playoff_pct < SEASON_OVER_PLAYOFF;
    return {
      voice: "moneyball",
      stance: over ? "split" : "lean_push",
      // Best ball has no trades and sets its own lineup, so its lines name no
      // trade, lineup or waiver move (design-qa on #356): the read, then "nothing to change".
      line: f.best_ball
        ? over
          ? `${atRecord(f, ctx)} the playoffs are out of reach. Best ball scores your top players on its own, so there is nothing to change.`
          : `Best ball rosters reset after the season and score your top players on their own. With your playoff chance at ${pct(f.playoff_pct)}, there is nothing to change this week.`
        : over
          ? `${atRecord(f, ctx)} the playoffs are out of reach, and redraft rosters reset after the season, so no trade changes the math.`
          : `Redraft rosters reset after the season, so selling banks no future value. With your playoff chance at ${pct(f.playoff_pct)}, no trade is needed this week.`,
    };
  }
  const cost = titleWorth * Math.max(0, -f.title_delta);
  const gain = f.value_kept_by_selling;
  const scale = Math.max(cost, gain, 1);
  const edge = (gain - cost) / scale;
  const stance: Stance =
    edge > 0.6 ? "sell" : edge > 0.25 ? "lean_sell" : edge < -0.6 ? "push" : edge < -0.25 ? "lean_push" : "split";
  const lost = Math.max(0, -f.title_delta);
  // Never print "costs 0%, worth 0": say the odds barely move instead.
  const oddsClause =
    Math.round(lost * 100) < 1
      ? "barely moves your chance to win the league (under 1 point)"
      : `costs ${oddsPointsWords(lost)} of league-win chance, worth ${countNoun(Math.round(cost), "value point")} at ${titleWorth} per title`;
  // Name what the number is: the offseason drop avoided, not the player's
  // value (2026-11-26: "keeps about 4" read against "worth about 24").
  const keptClause = Math.round(gain) < 1
    ? "avoids almost no offseason value drop"
    : `avoids ${dropPointsWords(gain)} of offseason drop`;
  return {
    voice: "moneyball",
    stance,
    // The sale named: one player on a per-player panel, the whole package on the card's panel (#570).
    line: `Selling ${ctx ? `${ctx.player} ` : f.sold ? `${f.sold} ` : ""}${keptClause} and ${oddsClause}.`,
  };
}

const GAMBLER_TAKE: Record<Stance, string> = {
  push: "Better than a fair share, so keep the roster that earned it.",
  lean_push: "Close enough to a fair shot to keep playing.",
  split: "Below a fair shot but not dead; only sell for a clear return.",
  lean_sell: "A long shot; start cashing chips.",
  sell: "A long shot; cash the chips.",
};
const GAMBLER_CARD_TAKE: Record<Stance, (p: string) => string> = {
  // A named action, not a slogan (AI8, issue #228).
  push: (p) => `better than a fair share, so keep ${p} and turn down offers below his value`,
  lean_push: (p) => `close enough to a fair shot to keep ${p}`,
  split: (p) => `below a fair shot but not dead, so move ${p} only for a clear return`,
  lean_sell: (p) => `a long shot, so start shopping ${p}`,
  sell: (p) => `a long shot, so cash in ${p} while the price holds`,
};

/**
 * A sell-side voice under a hold states its lean, never an order (issue #226,
 * design-qa on #499: "A long shot; cash the chips." under a Hold chip read
 * as act and do not act at once, ACTIONABLE_INTELLIGENCE AI2). Each pair
 * rephrases one sell-side sentence the builders above print, so a new
 * sell-side sentence without a pair fails `evals/league-call.test.ts`.
 */
const HOLD_REPHRASE: Array<[RegExp, string]> = [
  [/A long shot; cash the chips\.$/, "A long shot; the chips are worth cashing at a fair price."],
  [/A long shot; start cashing chips\.$/, "A long shot; worth shopping for a fair price."],
  [/a long shot, so start shopping (.+)\.$/, "a long shot, so $1 is worth shopping for a fair price."],
  [/a long shot, so cash in (.+) while the price holds\.$/, "a long shot, so $1 is worth cashing in while the price holds."],
  [/Sell the aging pieces before they lose more\.$/, "The aging pieces are worth selling before they lose more."],
  [/: sell (.+) before the value drops\.$/, ": $1 is worth selling before the value drops."],
  [/Lean toward selling\.$/, "The lean is toward selling."],
  [/, so lean toward selling (.+)\.$/, ", so the lean is toward selling $1."],
];

/** The line a voice prints under a hold: sell-side orders become a stated lean. */
export function holdDissentLine(v: Pick<VoiceRead, "stance" | "line">): string {
  if (v.stance !== "sell" && v.stance !== "lean_sell") return v.line;
  let line = v.line;
  for (const [re, to] of HOLD_REPHRASE) line = line.replace(re, to);
  return line;
}

export function gambler(f: VoiceFacts, ctx?: VoiceContext): VoiceRead {
  // Every Gambler call keys on the PRINTED odds and share, so two leagues
  // that both print "5% against 8%" always get the same verdict (#353 F2).
  const { fair, printedRatio, standing } = titleVsFair(f.title_pct, f.teams);
  if (seasonOnly(f)) {
    // Redraft pays nothing for cashing out, so a long shot swings for upside.
    const over = f.playoff_pct < SEASON_OVER_PLAYOFF;
    const stance: Stance = over ? "split" : standing === "above" ? "push" : "lean_push";
    return {
      voice: "gambler",
      stance,
      line: over
        ? `${atRecord(f, ctx)} your chance to win the league is ${pct(f.title_pct)}. The ticket is spent.`
        : `${atRecord(f, ctx)} your chance to win the league is ${pct(f.title_pct)} against an average team's ${share(fair)}. ${
            // The number, not the slogan (issue #228): "1.8 times an average team's".
            // Ratio of the two printed numbers, so "1.2 times" never sits next to "10% against 10%".
            f.best_ball
              ? standing === "above"
                ? `That is ${printedRatio.toFixed(1)} times an average team's chance.`
                : standing === "level"
                  ? "That is an average team's chance."
                  : "Best ball scores your top players each week, so upside weeks are how you catch up."
              : standing === "above"
                ? `That is ${printedRatio.toFixed(1)} times an average team's chance, and a sale cashes out nothing in redraft.`
                : standing === "level"
                  ? "That is an average team's chance, and a sale cashes out nothing in redraft."
                  : "There is nothing to cash out in redraft, so swing for upside."
          }`,
    };
  }
  // "Better than a fair share" only when the printed odds are above it.
  const stance: Stance = standing === "above" ? "push" : standing === "level" || printedRatio >= 0.6 ? "lean_push" : printedRatio >= 0.35 ? "split" : printedRatio >= 0.2 ? "lean_sell" : "sell";
  return {
    voice: "gambler",
    stance,
    line: ctx
      ? `At ${ctx.record}, your chance to win the league is ${pct(f.title_pct)} against an average team's ${share(fair)}: ${GAMBLER_CARD_TAKE[stance](ctx.player)}.`
      : `Chance to win the league ${pct(f.title_pct)} against an average team's ${share(fair)}. ${GAMBLER_TAKE[stance]}`,
  };
}

export function strategist(f: VoiceFacts, ctx?: VoiceContext): VoiceRead {
  // Same printed comparison as the Gambler, so the two lines never disagree.
  const contender = titleVsFair(f.title_pct, f.teams).standing !== "below";
  if (seasonOnly(f)) {
    const over = f.playoff_pct < SEASON_OVER_PLAYOFF;
    const at = atRecord(f, ctx);
    if (over) return { voice: "strategist", stance: "split", line: `${at} the season is over, and ${seasonWord(f)} has no next season to build for.` };
    if (f.best_ball)
      return contender
        ? { voice: "strategist", stance: "push", line: `${at} this is a real window. Best ball starts your top scorers each week on its own, so there is nothing to set.` }
        : { voice: "strategist", stance: "lean_push", line: `${at} you are behind. Best ball starts your top scorers each week on its own, so there is nothing to set.` };
    return contender
      ? { voice: "strategist", stance: "push", line: `${at} this is a real window, and redraft has no next season, so keep the roster and start your best lineup each week.` }
      : { voice: "strategist", stance: "lean_push", line: `${at} you are behind, but redraft has no next season to save for, so keep starting your best lineup.` };
  }
  const aging = f.roster_retained_share < 0.92;
  // "Holds its value" is about value retention, not age: a 0-11 roster can
  // hold its value and still be old (desk1 review: "the core is young" on a
  // 0-11 team read as wrong).
  const holds = f.roster_retained_share >= 0.98;
  const over = f.playoff_pct < SEASON_OVER_PLAYOFF;
  const kept =
    f.roster_retained_share > 0.98
      ? "The roster keeps nearly all of its value through the offseason"
      : `The roster keeps about ${share(f.roster_retained_share)} of its value through the offseason`;
  const keptLower = kept.charAt(0).toLowerCase() + kept.slice(1);
  // One sentence per case, so the line always agrees with the stance
  // (2026-11-25: "this core still rises. This is not the window." read as
  // a contradiction next to a lean-push stance).
  let stance: Stance;
  let line: string;
  if (holds && contender) {
    stance = "push";
    line = ctx
      ? `At ${ctx.record} this is a real window and ${keptLower}, so keep ${ctx.player} and keep going.`
      : `${kept}, and this is a real window. Keep going now; the core holds its value either way.`;
  } else if (holds) {
    stance = "lean_push";
    line = ctx
      ? over
        ? `At ${ctx.record} this season is over, but ${keptLower}, so there is no rush to move ${ctx.player} in a quick sale.`
        : `At ${ctx.record} this is not the window, but ${keptLower}, so hold ${ctx.player} for next season unless the offer is strong.`
      : over
        ? `${kept}. This season is over, but the core holds its value, so keep it for next season rather than selling cheap.`
        : `${kept}. This year is not the window, but the core holds its value, so keep it for next season rather than selling.`;
  } else if (aging && contender) {
    stance = "split";
    line = ctx
      ? `${kept}, so ${ctx.player} loses value by August, but at ${ctx.record} this is a real window: keep going only if you accept selling later for less.`
      : `${kept}, so the core is shrinking, but this is a real window. Keep going only if you accept selling later at a lower price.`;
  } else if (aging) {
    stance = "sell";
    line = ctx
      ? `${kept} and at ${ctx.record} this is not the window: sell ${ctx.player} before the value drops.`
      : `${kept}, so the core is shrinking and this is not the window. Sell the aging pieces before they lose more.`;
  } else if (contender) {
    stance = "lean_push";
    line = ctx
      ? `At ${ctx.record} this is a real window and ${keptLower}, so lean toward keeping ${ctx.player}.`
      : `${kept} and this is a real window. Lean toward keeping going.`;
  } else {
    stance = "lean_sell";
    line = ctx
      ? `At ${ctx.record} this is not the window and ${keptLower}, so lean toward selling ${ctx.player}.`
      : `${kept}, but this is not the window. Lean toward selling.`;
  }
  return { voice: "strategist", stance, line };
}

export interface Panel {
  voices: VoiceRead[];
  consensus: boolean;
  /** Mean stance score, -2 (sell) to +2 (push). */
  balance: number;
  headline: Stance;
}

export function convene(f: VoiceFacts, titleWorth = DEFAULT_TITLE_WORTH, ctx?: VoiceContext): Panel {
  const voices = [moneyball(f, titleWorth, ctx), gambler(f, ctx), strategist(f, ctx)];
  const scores = voices.map((v) => STANCE_SCORE[v.stance]);
  const balance = scores.reduce((s, x) => s + x, 0) / scores.length;
  const sides = new Set(scores.map((s) => Math.sign(s)));
  const consensus = sides.size === 1;
  const headline: Stance =
    balance <= -1.5 ? "sell" : balance <= -0.5 ? "lean_sell" : balance >= 1.5 ? "push" : balance >= 0.5 ? "lean_push" : "split";
  return { voices, consensus, balance, headline };
}
