# Design note: scout form works before its script loads

- **Pillar and purpose.** Marketing site: turn a visit into a connected Sleeper account. Parent: get managers in the door.
- **The user problem.** 338 of 349 scout-ad visits this week came from Facebook's or Instagram's in-app browser, and 2 started the form. On Slow 4G with a 4x CPU throttle, the form shows at 0.7 to 1.1 s but the script takes it over at 3.0 to 3.4 s. The form had no action, so a tap in that window reloaded the landing and dropped the username, with no event counted.
- **Outside evidence (OR37).** Not a policy change. In-app browsers on cell connections are the ad's audience, and progressive enhancement (a form that works without its script) is standard web practice.
- **Designed from the purpose.** A form should submit on the first tap whatever has loaded. Keep the scripted `onSubmit` (which counts the submit and shows the scouting line). Add `action`/`method` so the browser's own submit reaches a route that opens the same URL.
- **One source of truth.** `scoutGoUrl` (`src/lib/scout/scout-go.ts`) builds the fallback URL the same way the script does: `/my-league/<encoded name>`, the landing's query string and the section. The sections allowed are the landings' `hash` values.
- **Failure modes.** A missing referer drops the utm tags; the visitor still lands. Another site's referer is ignored. An unknown section is dropped (no open redirect: the target is always a same-origin path). A blank submit returns to its own landing.
- **What breaks at scale.** Nothing new: one redirect with no fetch. Sleeper load is the same as the scripted path.
- **How we will know it works.** `evals/scout-go.test.tsx` (the URL and the rendered form). The browser journey `scout-form-before-script` blocks the script chunks and taps on every deployment, and a production failure opens an incident like other journeys do. `[scout-go]` info logs count the taps that beat the script.
