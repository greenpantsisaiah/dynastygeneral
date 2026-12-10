# Design note: What's new and Feedback live in the top bar (#260)

- **Pillar and purpose.** Site chrome shared by `home`, `league-page`, `coach` and `marketing-site`. Each exists to put the user's first decision (or the signup) in front of them in the first screen; parent: help dynasty managers win the decision in front of them.

- **The user problem.** Four customer council runs on an iPhone: the fixed "NEW ▶ 3 ×" and "FEEDBACK" pills sat on the first /home team tile ("weakest QB room in the league: a 7-4 title threat..."), on the league page's "Win the league" season card, and on /pricing. Earlier (2026-11-30) they sat on the Coach input. Phone-first seats are most of the ad traffic.

- **Designed from the purpose.** Nothing should float over content. A floating control plus a "step aside when it collides" rule (`floating-pills.ts`, `data-floating-avoid`) only patches collisions somebody measured; every new surface is a new collision. Built from scratch, both controls belong in the page's header, which every page already has (SiteNav, sticky): in flow, never over content, one tap away at any scroll position. The opened states (release note, feedback modal) are user-opened overlays and portal to `<body>` so the bar's backdrop blur does not trap them. Kept: the release note content, dismissal key, the feedback modal and API, the rule that the signup, sign-in and lineup pages keep their phone bar to their one action. Replaced: the floating pills, the step-aside hook and its avoid markers. On phones the bar tightens (smaller wordmark, plan pill moves into the account menu where "Free plan" / "Pro plan" already shows; under 380px the logo mark stands alone) so everything fits one line at 360 and 390px.

- **One source of truth.** SiteNav is the one top bar; `HeaderExtras` is the one place both controls render. The three pages without SiteNav (/changelog, /library, /library/[slug]) gain it, so no page loses Feedback.

- **Failure modes.** A future control added with `fixed` (caught by the source guard and the journey check). A page without SiteNav would lose both controls (source guard fails). Bar overflow on narrow phones (measured at 360 and 390, signed in and out).

- **What breaks at scale.** Nothing new: no data, no fetches. SiteNav already read the session.

- **How we will know it works.** `evals/floating-pills.test.ts` (source guard, fails on main). `nothingFloatsOverContent` in `scripts/journeys/run.cjs` measures every fixed element against every text box in the first screen on /, /pricing, the league pages, /lineup (signed out) and /home, /account (signed in), at 390 and 1280, on every preview and nightly in production; a nightly failure opens an incident through the journeys workflow.
