/**
 * What every account gets today, as listed on /pricing. Exact approved
 * claim text from docs/team/claims-register.md, keyed by row id, so
 * evals/marketing-claims.test.ts can check each line against the register.
 */
export const PRICING_INCLUDES: ReadonlyArray<{ claim: string; text: string }> = [
  {
    claim: "C-018",
    text: "Type your Sleeper username and see every league you're in on one page: playoff and title odds, your best and thinnest position group against the league, and the rival you're chasing.",
  },
  {
    claim: "C-007",
    text: "Playoff and title odds come from 5,000 simulated seasons of each league.",
  },
  {
    claim: "C-016",
    text: "Every Tuesday during the season: your odds in each league and the trades worth trying, by email.",
  },
  {
    claim: "C-009",
    text: "Three analysts (the Moneyballer, the Strategist, the Gambler) weigh in on every keep-or-sell call in the brief, each on the same numbers.",
  },
  {
    claim: "C-012",
    text: "During a draft, one call per pick with the reasoning and the odds the player is still there at your next turn.",
  },
  {
    claim: "C-002",
    text: "Reads your league format off Sleeper: superflex, TE premium, kickers and defenses where your league rosters them.",
  },
  {
    claim: "C-015",
    text: "Unsubscribe from any email, no login.",
  },
];


/**
 * Founder Pro (Isaiah, decision card 2026-12-02: $10 a month or $90 a
 * year, price locked, first 100 accounts, nothing gated). Shown on
 * /pricing only while flag `founder_pro_offer` is on, which the checkout
 * launch turns on the day checkout is live. Claim rows are drafts until
 * the claims steward approves them; evals/marketing-claims.test.ts
 * blocks raising the flag's rollout before they are approved.
 */
export const FOUNDER_PRO_LINES: ReadonlyArray<{ claim: string; text: string }> = [
  {
    claim: "C-028",
    text: "Founder Pro: $10 a month or $90 a year, for the first 100 accounts. Your price stays the same for as long as you keep it.",
  },
  {
    claim: "C-029",
    text: "Nothing you use free today moves behind Founder Pro.",
  },
];

/**
 * The one price line every public surface prints (homepage hero, signup
 * form, /how-it-works, /pricing, page metadata). Before checkout opens it
 * is C-013 "Free during the beta."; the day flag `founder_pro_offer` turns
 * on, every surface switches to C-030 together, so no page keeps saying
 * "free during the beta" next to a paid plan (C-013 retires at checkout
 * launch). `short` is the mono microline form. Pass the flag value in
 * (server: `founderProOpen()` in src/lib/billing/founder-pro-open.ts).
 * Lint: evals/founder-pro-price.test.ts bans the literal elsewhere.
 */
export const PRICE_LINES = {
  beta: { claim: "C-013", text: "Free during the beta.", short: "Free during the beta" },
  founder: {
    claim: "C-030",
    text: "Free to use. Founder Pro is $10 a month or $90 a year for the first 100 accounts.",
    short: "Free to use",
  },
} as const;

export function priceLine(founderProOpen: boolean): string {
  return (founderProOpen ? PRICE_LINES.founder : PRICE_LINES.beta).text;
}

export function priceShort(founderProOpen: boolean): string {
  return (founderProOpen ? PRICE_LINES.founder : PRICE_LINES.beta).short;
}
