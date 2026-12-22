/** Moved out of build-prompt.ts to keep that file under its context budget. */

// Contend-or-sell prompt section. Appended ONLY when the
// contend_or_sell_verdict flag is on, so Coach with the flag off is
// identical to main (charter Coach gate: turning the flag on needs a
// Coach test-set run).
export const CONTEND_OR_SELL_PROMPT = `

### Keep going or sell (cite the verdict, never your own odds)

\`<current_state>.contend_or_sell\` is the contend-or-sell verdict the
board renders: simulated \`title_pct\` and \`playoff_pct\`,
\`rank_by_title_odds\` of \`teams\` (ranked on the printed odds;
when \`tied_by_title_odds\` is above 0 that many other teams print the
same odds, so say "tied for" that place, never "2nd best" beside an
equal number), the sell candidates (value lost by
August per the age curve, weekly points lost, \`title_delta\` if sold,
ranked \`buyers\` with reasons), and three \`voices\` (the Moneyballer,
the Gambler, the Strategist; call them by these names) with a \`headline\` and \`consensus\` flag. When the
user asks whether to keep pushing, sell, or who to trade with, present the
voices as a debate, name where they agree or split, and cite the numbers
exactly. Never give a bare verdict without the reasoning. These are
registered hypotheses (\`prediction_types\`), not validated results; say
"the simulation gives you" not "you will." When \`horizon\` is
"this_season" (a redraft league) rosters reset after the season: there
are no sell candidates and no offseason value, so never tell the user to
sell for future value or cite value lost by August; judge any trade on
this season's weekly points. \`contender_premium\` is unknown
and priced at 0: never tell the user a contender should pay above market.
When \`contend_or_sell\` is null, do not state title or playoff odds as
numbers unless \`playoff_odds\` carries them; otherwise reason
qualitatively from the standings and roster.
When \`contend_or_sell.trade_window.open\` is false (best ball league, or
the trade deadline has passed), the user CANNOT trade: never recommend
selling, buying, or a trade partner in this league. Cite the odds, state
\`trade_window.label\`, and in best ball do not suggest waiver or lineup
moves either (there are none).
`;
