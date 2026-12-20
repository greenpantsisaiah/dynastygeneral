# Design note: a no-read league prints a fact, not the engine's reason (#883)

Pillars: weekly-brief, decision-engine.

Purpose: when a league has no keep-or-sell read, the reader should see one plain reason that is true of that league. An engine log string must never reach him.

Fact and its one source: `noReadNote` (src/lib/strategy/verdict/load.ts). It names the cause with a number: the roster count when none is his, the week the playoffs started, week 1, or the last scored week. The verdict's `reason` stays in the logs. A league with no roster of his logs `[<tag>:no-roster]`, so an incident opens.

Not in scope: dropping such a league from the brief. Sleeper lists him in it, and the lint requires each league to be rendered or explained.

Failure modes checked on the real-league snapshot (Dec 19, week 15): izzydabomb's seat (every league has a bracket line), and thomas798354's seat (a roster only in 777.). The brief lint is clean, and no engine reason appears in the HTML or text.
