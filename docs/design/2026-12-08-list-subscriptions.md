# Design note: per-list email subscriptions (issue #371)

- **Pillar.** `email-delivery` (serves `weekly-brief`): every scheduled email reaches every eligible person, and nobody who said no.
- **The user problem.** One opt-out row stopped both the Tuesday brief and Game Day. A manager who only wanted the brief had to lose both, and the welcome email and any future email or text had no control of their own. Isaiah (2026-12-03): an architecture for individual subscriptions that can grow with more emails, fewer, or texts. Approved in his words the same day.
- **Designed from the purpose.** One registry of lists (id, channel, legal class, default) and one module every sender reads. A new email is a registry entry. Storage stays in `notifications` (no migration); the old opt-out kind becomes "stop everything", so nobody who unsubscribed starts getting mail.
- **Links.** Each recurring email's unsubscribe link names its list and stops only that list. The welcome is sent once, so its link (header and footer) stops every marketing list, as before #371; stopping only itself would stop nothing. The confirm page offers "Stop all emails" too. Links already in inboxes (no `v=2`) keep doing what they said: stop everything.
- **Account page.** One row per list with On or Off and a button; plain forms, no client JavaScript. A failed read says so instead of showing every list on.
- **How we would know it broke.** A send to an address whose list is off logs `[subscriptions:sent-to-opted-out]` and is skipped. The lint bans inline opt-out reads in senders.
- **Not in this PR.** Text and push lists (no sender exists yet). The welcome has no toggle because it sends once.
