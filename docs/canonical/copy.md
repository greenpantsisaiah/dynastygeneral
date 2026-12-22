# Canonical sources: Copy helpers

One function owns each computation below. Import it; never write a parallel one. The index of every domain is `CANONICAL_SOURCES.md` (generated from these files by `scripts/canonical/render-index.ts`). Add a new entry to the file that fits, using the template in `docs/canonical/README.md`.

### Ending a sentence on a name (one period)

- **Canonical**: `endSentence(t)` in `src/lib/voice/end-sentence.ts` (re-exported from `email/game-day/panel.ts`).
- **Returns**: the text with exactly one terminal mark: a name that already ends in a period ("Brian Thomas Jr.", "D.J. Moore", "12 Man.") keeps it, anything else gets one.
- **Relationship to `tidy`**: `tidy` (`game-day/panel.ts`) collapses a doubled period that a name ending in "." leaves in the middle of a string ("12 Man.." before a space). `endSentence` prevents the double at the end of a sentence; use it wherever a sentence's last word is a player, manager or team name, and `tidy` where a league name is joined into the middle of a line.
- **Anti-pattern**: `${name}.` on a name from Sleeper.
- **League names ending in "." (#828, #829)**: a league name like "12 Man." or "777." never sits mid-sentence or before a colon or question mark. End the sentence on it (`endSentence`, "your lowest-value bench player in 12 Man.") or bridge it (`beforeMark`). The weekly brief lint holds the rest (`leagueNameMarkFindings` in `email/trade-desk/lint.ts`: a colon, "?" or "bench" straight after the name). Locked by `evals/league-name-marks.test.ts`.
- **Bug class avoided**: issue #695 (2026-12-14), "Brian Thomas Jr.." in the Game Day check rows. Locked by `evals/game-day-check-clocks.test.ts`.

### Count nouns and joined lists (singular or plural, long lists capped)

- **Canonical**: `countNoun(n, singular, plural?)` ("1 week", "2 weeks"), `pluralize(n, singular, plural?)` (the word alone) and `joinList(items, { max?, conjunction? })` in `src/lib/voice/count-noun.ts`.
- **Returns**: the count with its noun in the right number; a joined list ("A, B and C"). `joinList` past `max` prints the first `max` and "and N more"; `conjunction: null` is commas only, for names that may themselves contain "and" (league names).
- **Anti-pattern**: `n === 1 ? "" : "s"` on a count noun, or a league or player list joined by hand. Lint "no hand-rolled count plural (use countNoun / pluralize)" in `evals/anti-patterns.test.ts` fails any new file with the pattern; the allowlist there (draft-only surfaces and verb agreement) only shrinks.
- **Plan footer**: `otherPlansRead` names every other league up to `OTHER_PLANS_INLINE_MAX` (6), because the named line is as short and says which league is which; past it, counts by plan, plan first ("Patient build 7, Contender 7"), never "7 Patient build". No link out: the "Each league" list holds every name. Game Day (`email.ts`, `moves.ts`, `panel.ts`) counts through `countNoun`; `panel.ts` `andList` keeps its semicolon rule for items with commas and otherwise delegates to `joinList`; league names there use `conjunction: null`.
- **Bug class avoided**: issue #633 (2026-12-13): "1 regular-season weeks left" on every league page in week 14. Issue #572 (2026-12-09 to 14): 14 league names joined with "and" on the plan card. Locked by `evals/copy-class.test.tsx` (real-league snapshot at week 14 plus a 20-league fixture).

### Client fetch errors (no raw "Failed to fetch" on a screen)

- **Canonical**: `friendlyFetchError(err, { action, retry })`, `isNetworkError(err)`, `isTimeoutError(err)` in `src/lib/http/fetch-error.ts`; Coach's time budget `coachModelTimeoutMs(elapsedMs)` and `COACH_CLIENT_TIMEOUT_MS` in `src/lib/coach/time-budget.ts`.
- **Returns**: the sentence a person sees when a request gets no answer ("The connection dropped before Coach's answer came back. Your question is still in the box; tap Send again."). A server's own reason passes through unchanged.
- **Rule**: every client component that calls `fetch()` and shows the error routes it through `friendlyFetchError`. Coach's model call gets only the time left in its 60 s function after the context build, with no retries, so a slow turn returns a clean reply instead of being killed; a turn over 40 s logs `[coach:slow]`. After a dropped connection Coach looks for a reply the server already saved (`/api/coach/[leagueId]/history`, every signed-in user, newest messages) before showing the error.
- **Anti-pattern**: `err instanceof Error ? err.message : ...` on a screen after a fetch; a fixed model timeout or SDK retries inside a time-limited function; a history read gated on a tier the write is not.
- **Bug class avoided**: 2026-12-11 Isaiah, Dynasty Disasters: a red "Failed to fetch" and no reply under a Stroud trade question. Locked by `evals/fetch-error.test.ts` and the browser journey `coach-connection-drops` (390px and desktop).
