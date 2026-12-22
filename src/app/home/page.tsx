/**
 * /home: the logged-in home across every league (round 4 of the
 * multi-league home design). The weekly email is the teaser; this page is
 * home. Both read one builder (`buildDecisionItems`), so an email button
 * (`/home?item={id}`) lands on the same item, worded the same way.
 *
 * Open to every signed-in user (flag `multi_league_home` promoted in #266).
 */

import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { EMAIL_READER_COOKIE, HOME_PREVIEW_COOKIE, SIGNUP_EMAIL_COOKIE, readEmailReader, readHomePreview, readSignupEmail } from "@/lib/auth/home-preview";
import { PreviewSignInLink } from "@/components/home/preview-sign-in-link";
import Link from "next/link";
import { SiteNav } from "@/components/site-nav";
import { getOptionalUser } from "@/lib/auth/session";
import { recordActivePreview } from "@/lib/growth/activity";
import { recordPageView, signInHref } from "@/lib/growth/product-events";
import { createClient } from "@/lib/supabase/server";
import { getNflState } from "@/lib/sleeper";
import { briefOwnerName } from "@/lib/email/build-brief";
import { type TradeItem } from "@/lib/decisions/items";
import { composeWeekDecisions, loadWeekInputs } from "@/lib/decisions/week-decisions";
import { loadEmailedClaims } from "@/lib/decisions/emailed-claims";
import { holdAsk } from "@/lib/email/trade-desk/render";
import { closedTradeNote, emailedTradeIsOpen, loadEmailedTradeById, loadEmailedTrades, type EmailedTradeLookup } from "@/lib/decisions/emailed";
import { getAdminClient } from "@/lib/supabase/admin";
import { ClosedNote, TradeCard } from "@/components/home/decision-feed";
import { FounderProStrip } from "@/components/home/founder-pro-strip";
import { founderProOpen } from "@/lib/billing/founder-pro-open";
import { founderProSoldOut } from "@/lib/billing/founder-pro-seats";
import { FocusScroll } from "@/components/home/focus-scroll";
import { DecisionHome } from "@/components/home/decision-feed";
import { buildDots } from "@/lib/email/trade-desk/builds";
import { BUILDS_ITEM } from "@/components/home/build-map";
import { EmailedBuildsView } from "@/components/home/emailed-builds-view";
import { loadEmailedMapByToken } from "@/lib/decisions/emailed";
import { readMapQuery } from "@/lib/strategy/build/map-image";
import { lineupPagePath } from "@/lib/email/game-day/links";
import { homeTeamTiles } from "@/lib/decisions/character";
import { gameClockFor } from "@/lib/decisions/game-clock";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/ratelimit";
import { cachedPreview, previewCacheKey, previewLimitLine } from "@/lib/home/preview-cache";

export const metadata = {
  title: "Home",
  description: "Every decision across your leagues, soonest deadline first.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ item?: string; d?: string; s?: string; src?: string; m?: string }>;
}) {
  const { item, d: mapD, s: mapS, m: mapM, src } = await searchParams;
  const loginHref = signInHref(item ? `/home?item=${encodeURIComponent(item)}` : "/home", src);
  const user = await getOptionalUser();
  // Activation and week-2 return (#365): fire-and-forget, never throws.
  if (user) recordPageView({ event: "home_view", userId: user.id, src });
  // Signed out: a fresh homepage signup carries a view-only preview of its
  // Sleeper username's public leagues (no session, no account data).
  // A welcome email link's reader token (moved into a cookie by src/proxy.ts):
  // a reader signed out on this device opens their own read, and the visit counts for them.
  // The reader cookie wins over a signup preview cookie on the same device, so
  // the read shown and the account counted are always the same person (#996).
  const reader = user ? null : readEmailReader((await cookies()).get(EMAIL_READER_COOKIE)?.value, Date.now());
  if (reader) recordPageView({ event: "home_view", userId: reader.userId, src });
  const previewUsername = user ? null : (reader?.username ?? readHomePreview((await cookies()).get(HOME_PREVIEW_COOKIE)?.value, Date.now()) ?? null);
  const hasSignupEmail = !user && readSignupEmail((await cookies()).get(SIGNUP_EMAIL_COOKIE)?.value, Date.now()) !== null;
  // The brief's build map (/home?item=builds&d=&s=) opens straight to the map
  // the email drew, signed in or out: the signed payload is all it shows, so
  // it loads without building every league (Isaiah, 2026-12-07: the tap
  // waited 8 seconds on the full /home and never showed the map).
  if (item === BUILDS_ITEM) {
    // Step 5 of the size fallback carries a short token, not the payload (#534).
    const payload = mapM
      ? await loadEmailedMapByToken(getAdminClient(), mapM)
      : readMapQuery(mapD ?? null, mapS ?? null);
    if (payload) return <EmailedBuildsView payload={payload} loginHref={loginHref} signedIn={!!user} />;
  }
  if (!user && !previewUsername) {
    // An email button (/home?item=trade:...) still opens its card without a
    // sign-in: the saved copy of that one emailed trade, view-only. The old
    // league trade link opened signed out; the /home link must too.
    if (item?.startsWith("trade:")) {
      const ip = clientIpFromHeaders(await headers());
      const [burst, daily] = await Promise.all([
        checkRateLimit("home-preview", ip),
        checkRateLimit("home-preview-daily", ip),
      ]);
      if (burst.allowed && daily.allowed) {
        const found = await lookupEmailedTrade(item);
        if (found) return <EmailedTradeView found={found} loginHref={loginHref} now={new Date()} />;
      } else {
        console.warn("[home:emailed-link-limited]", JSON.stringify({ ip_limited: true }));
      }
    }
    redirect(loginHref);
  }

  const supabase = await createClient();
  let username: string | null = previewUsername;
  let displayName: string | null = null;
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("sleeper_username, display_name")
      .eq("id", user.id)
      .maybeSingle();
    username = (profile?.sleeper_username as string | null) ?? null;
    displayName = (profile?.display_name as string | null) ?? null;
  }

  const nfl = await getNflState();
  if (!username || !nfl || !nfl.week) {
    return (
      <EmptyHome
        line={
          !username
            ? "No Sleeper account saved yet. Connect one and every league's decisions land here."
            : "Sleeper did not return the current NFL week. Retry in a minute."
        }
      />
    );
  }

  // Signed-out preview: the cookie is replayable for 24h, and each build
  // runs season simulations for every league. Per-IP limits first, then one
  // shared build per username per week (preview-cache.ts).
  // Growth funnel stage 3 (usage): signed-out preview visitors, hashed.
  if (previewUsername) recordActivePreview(previewUsername);
  if (previewUsername) {
    const ip = clientIpFromHeaders(await headers());
    const [burst, daily] = await Promise.all([
      checkRateLimit("home-preview", ip),
      checkRateLimit("home-preview-daily", ip),
    ]);
    const blocked = !burst.allowed ? burst : !daily.allowed ? daily : null;
    if (blocked) {
      console.warn("[home:preview-limited]", JSON.stringify({ limit: blocked.limit, reset_ms: blocked.reset_ms }));
      return (
        <EmptyHome
          line={previewLimitLine(blocked.limit, burst.allowed ? "day" : "10 minutes", blocked.reset_ms)}
          href={loginHref}
          linkLabel="Sign in to keep going"
        />
      );
    }
  }
  const season = nfl.season;
  const week = nfl.week;
  const seasonType = nfl.season_type;
  const load = () => loadWeekInputs({ username, season, week, seasonType, logTag: "home", withCharacter: true });
  const inputs = previewUsername ? await cachedPreview(previewCacheKey(username, season, week), load) : await load();
  const { leagues, lineups } = inputs;
  if (leagues.length === 0) {
    const trade = item?.startsWith("trade:") ? "That trade from your email is off: this account has no league to make it in. " : "";
    return <EmptyHome line={`${trade}No ${nfl.season} Sleeper leagues found for ${username}. Join or connect one and its decisions land here.`} />;
  }
  const now = new Date();
  // One build for /home and the league page (week-decisions.ts): the trade
  // desk model, the email's claims pinned until the next brief, and a trade
  // the email sent kept as emailed until its trade-by time.
  const { items, digest, holds, tradeNotes, playoffChanges } = composeWeekDecisions({
    inputs,
    ownerName: briefOwnerName(displayName, username),
    tier: user?.tier ?? "free",
    season: nfl.season,
    seasonStartDate: nfl.season_start_date,
    now,
    emailedClaims: user ? await loadEmailedClaims(supabase, user.id, now) : null,
    emailedTrades: user ? await loadEmailedTrades(supabase, user.id, now) : [],
    lineups,
  });

  // An email link whose trade is no longer on the page (trade-by time
  // passed, or this week's read dropped it): say it is off and what to do.
  const missing = !!item && item.startsWith("trade:") && !items.some((i) => i.id === item);
  const emailedCopy = missing ? await lookupEmailedTrade(item!) : null;
  const closedNote = missing
    ? closedTradeNote(
        emailedCopy && (!user || emailedCopy.userId === user.id) ? emailedCopy.item : null,
        now,
        items.filter((i) => i.kind === "trade").length,
      )
    : null;

  const q = new URLSearchParams({ username, season: nfl.season }).toString();
  const showFounderPro = founderProOpen() && user?.tier !== "pro" && !previewUsername;
  const founderProSoldOutNow = showFounderPro ? await founderProSoldOut() : false;
  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-background">
        {previewUsername && <PreviewBanner username={previewUsername} loginHref={loginHref} canEmailLink={hasSignupEmail} />}
        <DecisionHome
          digest={digest}
          items={items}
          focusId={item ?? null}
          closedNote={closedNote}
          holds={holds.map((h) => ({
            leagueId: h.leagueId,
            leagueName: h.leagueName,
            line: h.line,
            changedFrom: h.changedFrom ?? null,
            coachHref: `/leagues/${h.leagueId}/coach?${q}&ask=${encodeURIComponent(holdAsk(h, { from: "app" }))}`,
          })).concat(
            tradeNotes.map((n) => ({
              leagueId: n.leagueId,
              leagueName: n.leagueName,
              line: n.line,
              changedFrom: n.changedFrom,
              coachHref: `/leagues/${n.leagueId}/coach?${q}&ask=${encodeURIComponent(n.coachAsk)}`,
              kicker: "Emailed trade",
            })),
          )}
          lineups={lineups}
          builds={((dots) => leagues.filter((l) => l.builds?.length).map((l) => ({ leagueId: l.leagueId, leagueName: l.leagueName.trim(), oneSeason: l.kind === "redraft" || l.kind === "best_ball", dot: dots.get(l.leagueId) ?? "#6B7280", builds: l.builds ?? [] })))(buildDots(leagues))}
          teams={homeTeamTiles(leagues, { items, firstMoves: lineups?.firstMoves, playoffChanges, clockOf: (id) => gameClockFor(inputs, id, now) })}
          hrefs={{
            offer: (t) => `/leagues/${t.league_id}/trade?${q}${tradeCheckParams(t)}`,
            coach: (t) => `/leagues/${t.league_id}/coach?${q}&ask=${encodeURIComponent(t.kind === "claim" ? t.coach_ask : `Talk me through this call: ${t.title}`)}`,
            lineup: (id) => lineupPagePath(id, username),
            league: (id) => `/leagues/${id}?${q}`,
            item: (i) => `/home?item=${encodeURIComponent(i.id)}`,
            // /leagues redirects a signed-out reader to /login (design-qa on #996).
            allLeagues: previewUsername ? null : "/leagues",
          }}
        />
        {showFounderPro && !founderProSoldOutNow ? <FounderProStrip leagueCount={leagues.length} /> : null}
      </main>
    </>
  );
}

/** Prefills the trade check with the opening offer (send, receive, manager). */
function tradeCheckParams(t: TradeItem): string {
  if (!t.offer) return "";
  return `&${new URLSearchParams({ send: t.offer.send.join(", "), receive: t.offer.receive.join(", "), manager: t.manager }).toString()}`;
}

/** The saved emailed trade for an item id (service role: the reader may be signed out). */
async function lookupEmailedTrade(itemId: string): Promise<EmailedTradeLookup | null> {
  try {
    return await loadEmailedTradeById(getAdminClient(), itemId);
  } catch (err) {
    console.error("[home:emailed-link]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return null;
  }
}

/** The Sleeper username behind an emailed trade, for the public trade page link. */
async function sleeperUsernameFor(userId: string): Promise<string | null> {
  try {
    const { data } = await getAdminClient().from("profiles").select("sleeper_username").eq("id", userId).maybeSingle();
    return (data?.sleeper_username as string | null) ?? null;
  } catch (err) {
    console.error("[home:emailed-link]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return null;
  }
}

/**
 * Signed-out view of one emailed trade: the card exactly as the email sent
 * it (open trade) or the closed note (trade-by time passed), plus sign-in.
 * Shows only what the email already carried; no other league or account data.
 */
async function EmailedTradeView({ found, loginHref, now }: { found: EmailedTradeLookup; loginHref: string; now: Date }) {
  const t = found.item;
  const open = emailedTradeIsOpen(t, now);
  const username = open ? await sleeperUsernameFor(found.userId) : null;
  const offerHref = username && t.league_id
    ? `/leagues/${t.league_id}/trade?${new URLSearchParams({ username, season: t.season }).toString()}${tradeCheckParams(t)}`
    : loginHref;
  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-background">
        <div className="border-b border-accent/30 bg-accent/10">
          <div className="mx-auto flex max-w-3xl flex-col gap-2 px-6 py-3 text-sm">
            <p className="text-foreground">
              {open
                ? "This is the trade as your email sent it. Sign in to see every league and open Coach."
                : "This trade came from your email. Sign in to see this week's read for every league."}
            </p>
            <Link href={loginHref} className="font-semibold text-accent underline">
              Sign in
            </Link>
          </div>
        </div>
        <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-7 sm:px-6">
          {open ? (
            <>
              <TradeCard item={t} open focused emailOnly offerHref={offerHref} offerLabel={username ? undefined : "Sign in to open the offer"} coachHref={loginHref} />
              <FocusScroll id={t.id} />
            </>
          ) : (
            <ClosedNote note={closedTradeNote(t, now, null)} />
          )}
        </div>
      </main>
    </>
  );
}

/**
 * Shown on the view-only preview a homepage signup lands on. Says what this
 * is (public Sleeper leagues, no sign-in yet) and where signing in leads.
 */
function PreviewBanner({ username, loginHref, canEmailLink }: { username: string; loginHref: string; canEmailLink: boolean }) {
  return (
    <div className="border-b border-accent/30 bg-accent/10">
      <div className="mx-auto flex max-w-3xl flex-col gap-2 px-6 py-3 text-sm">
        <p className="text-foreground">
          Preview built from {username}&apos;s public Sleeper leagues. Sign in to keep it, open Coach and draft offers.
        </p>
        {canEmailLink ? (
          <PreviewSignInLink />
        ) : (
          <Link href={loginHref} className="font-semibold text-accent underline">
            Sign in
          </Link>
        )}
      </div>
    </div>
  );
}

function EmptyHome({
  line,
  href = "/leagues",
  linkLabel = "Go to my leagues",
}: {
  line: string;
  href?: string;
  linkLabel?: string;
}) {
  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-background">
        <div className="mx-auto max-w-3xl px-6 py-12">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">Home</h1>
          <p className="mt-3 text-muted">{line}</p>
          <Link href={href} className="mt-6 inline-block text-sm text-accent underline">
            {linkLabel}
          </Link>
        </div>
      </main>
    </>
  );
}
