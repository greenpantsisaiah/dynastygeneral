# DynastyGeneral style guide: Value and Delight

Written 2026-12-14 by the team, from research into what people in sports and fantasy actually share and come back to. Isaiah asked the team to own its taste instead of asking him for examples ("Go look at what in this category is shareable, delightful, etc, and build ME a style guide"). This is that guide. The judge grades Delight against it (QUALITY_BAR part B), design-qa cites it by section, and the product lead's weekly ceiling mockup must name which section it applies.

It sits on top of the floor, not instead of it: BRAND_VOICE (Voice A, no em dashes), ACTIONABLE_INTELLIGENCE (every item is a move or a hold) and the owner rules still bind. Delight never buys a wrong or vague call.

## 1. What people in this category share, and why

| Product | What gets shared | Why it works | What we take |
|---|---|---|---|
| Spotify Wrapped | One stat per full-screen card: top artist, minutes, a "listening personality", an audio twin | It is about *me*, it is specific and a little surprising, and each card is one idea that crops into a phone story. Spotify built 2026's cards as physical objects (trading cards for artists, a receipt for minutes, a vinyl box for albums) and lets the swipe set the pace. The most shared cards were the most niche. | Identity first. One idea per card. Physical metaphors. The niche fact beats the general one. |
| Strava | A titled activity ("Finally beat the hill"), PR medals, the map, transparent "sticker stats" over a photo | The athlete names the moment, and the stats sit on their own photo instead of replacing it. Kudos come from people who know the effort. | Name the moment. Let the user's own team be the picture, our numbers the sticker. |
| FiveThirtyEight and 50+1 forecasts | The chance, drawn as many simulated outcomes (dots or squares), with annotations that teach how to read it; toss-ups first | Uncertainty you can see is believable, and an annotated chart reads faster than its axes. Inverted pyramid: verdict, then the chart, then the table. | Show the 5,000 seasons, do not footnote them. Annotate the chart in words. Lead with the close races. |
| Sleeper | League chat, reactions, playful push copy, dark cards with team avatars | The league is the social unit, and the app talks like someone in it. | Write for the chat. Every share is to people who know the teams. |
| Bracket forecasts (FiveThirtyEight March Madness) | Each team's chance to reach every round, as a table people screenshot to defend a pick | In a knockout the bracket is the story: who you play next, and the chance you get through it, round by round. | In fantasy playoff weeks, lead the tile with the named opponent and this game's odds; drop the season-standing sentence. (Ceiling 2026-12-21) |
| Trade calculators (KTC and others) | A screenshot of two sides with a verdict bar, posted to settle an argument | It ends or starts an argument in one glance. | A verdict with both numbers, drawn as two bars, is the most shareable unit we have. |
| Weekly recaps and power rankings (league-mate written) | The roast line: "Bench Disaster of the Week", "the fleecing" | Banter about named people over real numbers. | Named awards, wit aimed at situations, the number as the punchline. |
| Duolingo | The owl, the streak, the cheeky push copy | A character with a point of view, consistent everywhere, that is sometimes funny on purpose. | One voice, one point of view, and small surprises in the copy where nothing is at stake. |
| Apple Weather | Big number plus condition, then the hourly chart | The answer in one second, the detail one scroll below. | This is the "weather page" Isaiah asked for in May: number and verdict, then the chart. |

Sources: Fast Company on Wrapped 2026 design (fastcompany.com/91650768); FiveThirtyEight's March Madness forecast method (fivethirtyeight.com/features/how-our-march-madness-predictions-work); 50+1's 2026 forecast design notes (blog.fiftyplusone.news); FiveThirtyEight's 2020 forecast design writeup; Strava sharing docs and sticker stats coverage (support.strava.com, bikeradar.com); FantasyPros on Sleeper's design (2021); Duolingo's published voice and brand guidelines.

## 2. Seven things that make a screen worth sharing

Every Delight grade of 8 or more shows at least three of these. The judge names which.

1. **It is about my team, and it says something about me.** "Youngest core in your leagues: 12 Man., 24.0 years" beats any league-wide stat.
2. **A surprising, specific number.** Not "your bench was strong" but "you left 41.2 points on your bench, 2nd most in the league."
3. **It settles or starts an argument.** Two sides, both numbers, a verdict: who won the trade, who is the real favorite, who got sniped.
4. **It has a name.** Moments get titles: "The Snipe", "Bench Disaster", "Root for Mafew666 to lose". A named thing gets repeated in the chat.
5. **It compares me to people I know.** Ranks, races and games back against league-mates by name, never against "the average user".
6. **One idea per frame, legible as a thumbnail.** It crops to 4:5 or 9:16 on a phone with nothing cut off and the biggest thing on it being the number.
7. **The mark is small and the content is the ad.** dynastygeneral.app in the corner of a share card, never a banner.

## 3. Value: what earns an 8

- **The first phone screen answers the decision in front of them.** Verb, who, where the button lands, by when. A screen that opens with a status recital ("Preview built before...", "Week 13 is in") spends the user's best second on us.
- **A league fact no other site has.** The rival who needs your spare WR, the 2-point gap that decided the start, the 1st you hold from a team that keeps losing.
- **Both numbers, every time a call is close.** The user trusts the hold because they can see the comparison.
- **The data is the interface.** Rows, bars, chips and dots carry the read; sentences explain the one thing the chart cannot. If a sentence lists more than three numbers, it wants to be a row.
- **Every league is there.** Hiding leagues behind "show more" makes the user check Sleeper instead.
- **Short because it is sharp, not because of a count.** No length number is a goal. A surface gets shorter when each block earns its place: if removing a block would not change a decision or a smile, it goes.

## 4. Delight toolbox (approved patterns)

Use these. Each carries a real number; each is checked by honest-first (REDESIGN Principle 13): commiserate only when the user was ahead, needle only when they left a real gap.

| Pattern | Example in our product | Rule |
|---|---|---|
| Named weekly awards | "Bench Disaster: 41.2 points left on the bench in 12 Man., most in your leagues." "Fleecing of the week: Sweat91 got Jameson Williams for 12% under value." | At most one award per surface per week, from the engine's numbers. Aim at situations and at rivals, gently; never mock the user for a call that was right. |
| Root-for lines | "This week: root for Mafew666 to lose. You hold their 2027 1st." | Already shipped in the brief. Promote it: it is the single most chat-worthy line we write. Give it its own row with the pick it moves. |
| The simulation, drawn | A strip of 100 small squares, 20 filled, under "20% to win The Final Countdown" | Show the chance as outcomes, 50+1 style, with a one-line annotation. Never a gauge. |
| Races | Rival bars with games back, "2 GB" chip | Always named rivals, never "the field". |
| Physical metaphors | Team build as a trading card (age, star share, rooms as stats); a trade verdict as a receipt; the week's calls as a report card | One metaphor per surface, used where the object really has that shape. |
| Nerd flex, kept small | "Chances come from 5,000 simulated seasons" as a tap-open footnote with the dot chart | The flex is the work, shown; never a brag line. |
| Microcopy with a wink | Loading: "Simulating 5,000 seasons of your league." Empty bench: "Nobody on the bench beats a starter. Rare." | Wit lives where nothing is at stake: loading, empty states, sign-offs, all-clear lines. Never in a hold reason, a money line or an error. |
| Delta marks | "up 30" in green on the playoff chance that moved | The numbers that changed carry the mark; nothing else does. |

Hard limits: at most one joke per screen; no pop-culture quotes or memes we do not own; no emoji in our copy (team names keep theirs); no exclamation points; no fake urgency; humor never ships on a call the engine is unsure of.

## 5. Visual system

- **Type.** Body 15 to 16px on a phone, never under 12px for anything a user must read; nothing under 9px at all (the layout lint fails it). One hero number per card, large and tabular. Labels in small caps are seasoning, not content.
- **Names wrap, never cut.** A manager or league name is identity; truncating "GrizzlyAdamsdidhaveaBeard" to "GrizzlyAd..." erases it. Wrap to a second line instead. The layout lint fails cut-off text.
- **Nothing overlaps, nothing floats over content at rest.** Checked by the layout lint and the floating-chrome journey on every page at 390px and 1280px.
- **Color means something.** One accent. Green is good for the user, red is bad, amber is a deadline. League colors identify leagues and nothing else.
- **Cards are units.** One idea per card, a title that is the verdict, the number big, the reason in one line, the action as the button. If you cannot crop it into a share image as it is, it is two cards.
- **Charts are annotated.** A chart carries a one-line reading in words ("You are the youngest team in 3 of your 5 dynasty leagues"), and the axis labels say what they measure in plain words.
- **The share card.** 1080x1350 (4:5) for posts, 1080x1920 for stories, dark background, one stat or one verdict, team and league names, the mark bottom right. Rendered from the same canonical as the page, never retyped.

## 6. Words, before and after (from the 2026-12-14 brief)

| Before | After | Why |
|---|---|---|
| "Preview built before Week 14 is final, so it shows Week 13 results. The send recomputes every number from Week 14 final scores." (first line of the email) | Move it to the footer for previews; the real send opens with the move. | The first line is the most valuable real estate we own. |
| "No trade worth trying this week. 6 of your 8 leagues are past the trade deadline or best ball. In the 2 leagues with a read, the analysts see no sale worth trying. Every number below comes from 5,000 simulated seasons..." | "No trades this week: 6 leagues are past the deadline, and nothing in the other 2 clears the bar." | One fact per clause. The simulation note belongs to the chart that uses it. |
| "Tank means bottom 3 in roster value with future picks in the bottom half, or the bottom third in both roster value and future picks, and you are 8th of 10 in roster value and 9th in picks." | A plan row: "Europa · Tank · 8th of 10 in value, 9th in picks", definition one tap away. | Definitions are layer 3. The row is the interface. |
| "Jalen McMillan is the lowest-value player on your Europa bench (6 value points). All three analysts agree." | Keep it. | Specific, short, both facts, the agreement stated. This is the bar. |
| "This week: root for Mafew666 to lose. You hold their 2027 1st." | Keep it, and give it its own row. | A named rival, a real stake, a reason to watch Sunday. |

## 7. Exemplars by principle

These replace the `[ISAIAH]` slots in PRINCIPLES.md. External exemplars set the bar; internal ones are our best current instance. The judge cites them.

| Principle | External exemplar | Our best instance today | Our worst instance today |
|---|---|---|---|
| F1 Scan, focus, consume | Apple Weather: number and condition, then the hourly chart | /home headline "2 lineup decisions today." | The weekly email's first screen (no day or time) |
| F2 The information is the interface | Trade calculator two-bar verdict; 50+1 searchable toss-up table | The builds map (Isaiah loved it, 2026-12-05) | Plan definitions written as sentences |
| F3 Fresh, visible delta | Strava's PR medal on the segment you just beat | Playoff chance "up 30" marks in the brief | Nothing on /home or the league page says what changed |
| F4 Fun with a real number | Wrapped's trading cards and receipts; league-mate power-ranking roasts | "Root for Mafew666 to lose" | The league page: no rival, race or hook |
| F5 Characterize my teams | Wrapped's listening personality | Builds map name lines ("Prime, WR-led, stars, light at RB") | Record-and-odds-only league rows |
| F6 Competing voices | Sports staff-prediction grids, where experts disagree in public | "Moneyballer would cut Robert Henry Jr. instead" | Single-verdict cards outside trades and drops |
| F7 Casual user feels like a genius | Google Flights' "prices are low, $80 cheaper than usual" | Claim cards (add, drop, both values, analysts agree) | If-chains in game-day early calls |
| F8 Built to be shared | Wrapped cards; Strava sticker stats; trade-calculator screenshots | The EV-bank share card (draft season) | No in-season share card exists |

## 8. What scores Delight 0 (any one of these)

- Text drawn over text, a name cut off, text off the screen edge, anything under 9px (the layout lint catches these).
- Raw ids, field names, "undefined", "NaN", template braces, "the the".
- A wall: a paragraph a reader has to read twice.
- If-chains ("If X is ruled out by Y, start Z, unless...").
- A generic sentence that would be true of any team.
- Hedging, AI filler, status recitals, fake urgency.
- A joke on a wrong or uncertain call.

## 9. How the judge uses this guide

For each surface, the judge grades Value and Delight (0 to 10, QUALITY_BAR part B) with one quoted line each, names which of the seven shareable traits (section 2) are present, reads every visible sentence on the 390px render and lists any that would make a league-mate laugh at us rather than with us, and names the one toolbox pattern (section 4) that would raise Delight most. The product lead's mockup that week applies it.
