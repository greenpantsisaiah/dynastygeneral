# Waiver pool and the "would not start" check (2026-12-15)

Pillar: lineup-waivers (parent: help managers win the decision in front of them).

## The decision
Which free agent to claim this week, and when to make no claim.

## What was wrong
1. The free-agent pool excluded every player in the draft's pick log for the whole season. A player drafted in August and dropped in October never came back as an add. Imaginary Football had Jayden Daniels and Matthew Stafford on no roster, and the brief never offered either. Europa's open FLEX went to Raheim Sanders (9.2) while Pat Bryant (9.9) sat unclaimed.
2. "X would not start for you" was printed whenever a value-ranked add filled no empty, hurt or thin spot. No projection was compared. Design-qa on #739 caught it.

## The fix, at the shared layer
- `getAvailablePlayers` uses the same gate as `ownedPlayerIds`: the pick log while the draft is live, the rosters after. The integrity check uses that gate too.
- `waiverClaims` compares Sleeper's projection for each add against the starter he would replace (`startWords`). "Would not start" only prints with both numbers. A free agent projected `SWAP_GAP_PTS` (2) or more over a starter is a claim. Under that gap, the checked line names the closest free agent and both projections.

## Proof
`evals/waiver-pool-starts.test.ts` runs on the Dec 15 real-league snapshot:
- every unrostered QB projected 15+ is in each pool;
- every projection the brief prints matches Sleeper's;
- Imaginary Football's line reads "Geno Smith (QB), projects 20.1 this week, 1.0 points over your starting QB Bryce Young (19.1)".

A synthetic 3-point gap becomes a claim. A 1-point gap stays a hold.
