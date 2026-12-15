# Brief size fallback: short map token (#534)

Purpose: the weekly brief arrives whole in Gmail (clips near 102 KB) and its map link still opens signed out.

Rule (product lead, 2026-12-08): step 4 drops the picture and the dot sentence; step 5 swaps the signed payload in the link for a short saved-map token. Steps 1 to 3 do not change.

One source: the payload the email drew is the payload the link opens, stored under a content-addressed token and checked against it on read.
