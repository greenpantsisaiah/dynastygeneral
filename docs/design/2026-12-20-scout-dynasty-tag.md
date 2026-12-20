# Scout ad read counts real dynasty players

Pillar: grow (signup funnel). Serves: the Dec 21 to 27 team-type message test is judged on real dynasty players, not every username typed (Isaiah, 2026-12-20: "use it to qualify if they even do dynasty fantasy").

## Change
- `scout_result_view` carries one yes/no, `dynasty`: the scouted Sleeper username has at least one dynasty or keeper league (`res.leagues[].kind` from `loadLeagueScout`, already loaded for the page). No username, league id or name is sent or stored.
- `tallyFunnel` counts `dynasty_results` (once per visit) and `scout_untagged` (rows from before the tag).
- Daily report: a "Typed a username with a dynasty league" column in the campaign table, and a new "League scout by ad" table per utm_campaign + utm_content (nine, plan, card) for ads that reached the scout. An untagged count prints beside it, so a 0 never reads as "no dynasty players" when the rows were simply not tagged.
- Storage: nullable `funnel_events.dynasty boolean` (migration 0026, its own PR because production migrations need Isaiah's yes). Until it applies, the insert retries without the tag and the loader selects without the column, so no row and no report is lost.

## Not tagged
`scout_submit` fires in the browser before the lookup, so it cannot know the leagues. The result view is the step that knows.
