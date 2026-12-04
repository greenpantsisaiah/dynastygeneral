/**
 * /home: the logged-in home across every league (round 4 of the
 * multi-league home design). The weekly email is the teaser; this page is
 * home. Both read one builder (`buildDecisionItems`), so an email button
 * (`/home?item={id}`) lands on the same item, worded the same way.
 *
 * Dark behind `multi_league_home`. Admins (ADMIN_EMAILS) see it for preview;
 * everyone else is sent to /leagues until the flag goes on.
 */

import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { HOME_PREVIEW_COOKIE, SIGNUP_EMAIL_COOKIE, readHomePreview, readSignupEmail } from "@/lib/auth/home-preview";
import { PreviewSignInLink } from "@/components/home/preview-sign-in-link";
import Link from "next/link";
import { SiteNav } from "@/components/site-nav";
import { getOptionalUser } from "@/lib/auth/session";
import { isAdminEmail } from "@/lib/auth/admin";
import { flagOn } from "@/lib/flags/server";
import { createClient } from "@/lib/supabase/server";
import { getNflState } from "@/lib/sleeper";
import { briefOwnerName, buildBriefLeagues } from "@/lib/email/build-brief";
import { buildTradeDeskModel } from "@/lib/email/trade-desk/model";
import { buildDecisionItems, type TradeItem } from "@/lib/decisions/items";
import { loadEmailedClaims, pinEmailedClaims } from "@/lib/decisions/emailed-claims";
import { holdAsk } from "@/lib/email/trade-desk/render";
import { closedTradeNote, emailedTradeIsOpen, loadEmailedTradeById, loadEmailedTrades, overlayEmailedTrades, type EmailedTradeLookup } from "@/lib/decisions/emailed";
import { getAdminClient } from "@/lib/supabase/admin";
import { ClosedNote, TradeCard } from "@/components/home/decision-feed";
import { FocusScroll } from "@/components/home/focus-scroll";
import { DecisionHome } from "@/components/home/decision-feed";
import { loadLineupPanel } from "@/lib/email/game-day/load";
import { lineupPagePath } from "@/lib/email/game-day/links";
import { buildLineupDesk, type LineupDesk } from "@/lib/email/game-day/panel";
import { attachFirstMove, teamTile } from "@/lib/decisions/character";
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
  searchParams: Promise<{ item?: string }>;
}) {
  const { item } = await searchParams;
  const loginHref = `/login?next=${encodeURIComponent(item ? `/home?item=${item}` : "/home")}`;
  const user = await getOptionalUser();
  // Signed out: a fresh homepage signup carries a view-only preview of its
  // Sleeper username's public leagues (no session, no account data).
  const previewUsername = user ? null : readHomePreview((await cookies()).get(HOME_PREVIEW_COOKIE)?.value, Date.now());
  const hasSignupEmail = !user && readSignupEmail((await cookies()).get(SIGNUP_EMAIL_COOKIE)?.value, Date.now()) !== null;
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
  if (user && !flagOn("multi_league_home", user.id) && !isAdminEmail(user.email)) redirect("/leagues");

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
  const load = () =>
    Promise.all([
      buildBriefLeagues({
        username,
        season,
        nflWeek: week,
        seasonType,
        logTag: "home",
        withCharacter: true,
      }),
      seasonType === "regular" ? loadLineupDesk(username, season, week) : Promise.resolve(null),
    ]);
  const [{ leagues, resultsWeek }, lineups] = previewUsername
    ? await cachedPreview(previewCacheKey(username, season, week), load)
    : await load();
  if (leagues.length === 0) {
    const trade = item?.startsWith("trade:") ? "That trade from your email is off: this account has no league to make it in. " : "";
    return <EmptyHome line={`${trade}No ${nfl.season} Sleeper leagues found for ${username}. Join or connect one and its decisions land here.`} />;
  }
  const now = new Date();
  const model = buildTradeDeskModel({
    ownerName: briefOwnerName(displayName, username),
    tier: user?.tier ?? "free",
    resultsWeek,
    leagues,
    seasonStartDate: nfl.season_start_date,
    // Same rule as the email: a trade whose trade-by time has passed is gone.
    now,
  });
  // The email's claims stay until the next brief, while they can still be made (emailed-claims.ts).
  const pinned = pinEmailedClaims({ model, emailed: user ? await loadEmailedClaims(supabase, user.id, now) : null });
  const live = buildDecisionItems({ model: pinned, season: nfl.season });
  // A trade the email sent stays here as emailed until its trade-by time,
  // so the email and the app never name different buyers.
  const { items, digest } = overlayEmailedTrades({
    ...live,
    emailed: user ? await loadEmailedTrades(supabase, user.id, now) : [],
    now,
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
          holds={(pinned.claimHolds ?? []).map((h) => ({
            leagueId: h.leagueId,
            leagueName: h.leagueName,
            line: h.line,
            changedFrom: h.changedFrom ?? null,
            coachHref: `/leagues/${h.leagueId}/coach?${q}&ask=${encodeURIComponent(holdAsk(h))}`,
          }))}
          lineups={lineups}
          teams={leagues.flatMap((l) => {
            const t = l.character ? teamTile(l.leagueId, l.leagueName, l.character) : null;
            return t ? [attachFirstMove(t, { lineupMove: lineups?.firstMoves?.[l.leagueId] ?? null, items })] : [];
          }).sort((a, b) => b.order - a.order)}
          hrefs={{
            offer: (t) => `/leagues/${t.league_id}/trade?${q}${tradeCheckParams(t)}`,
            coach: (t) => `/leagues/${t.league_id}/coach?${q}&ask=${encodeURIComponent(t.kind === "claim" ? t.coach_ask : `Talk me through this call: ${t.title}`)}`,
            lineup: (id) => lineupPagePath(id, username),
            league: (id) => `/leagues/${id}?${q}`,
            item: (i) => `/home?item=${encodeURIComponent(i.id)}`,
            allLeagues: "/leagues",
          }}
        />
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

/** Most time /home waits on the lineup panel before rendering without it. */
const LINEUP_BUDGET_MS = 20_000;

/**
 * This week's lineup panel (the Game Day email's three-analyst read). A
 * failure or a slow Sleeper never blocks /home: the page renders without
 * the card and the failure is logged with a tag, so it becomes an incident.
 */
async function loadLineupDesk(username: string, season: string, week: number): Promise<LineupDesk | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      console.error("[home:lineups] lineup panel exceeded", LINEUP_BUDGET_MS, "ms; rendering without it");
      resolve(null);
    }, LINEUP_BUDGET_MS);
  });
  const work = (async () => {
    try {
      const res = await loadLineupPanel({ username, season, week, now: new Date(), logTag: "home:lineups" });
      if ("error" in res) {
        console.error("[home:lineups]", res.error);
        return null;
      }
      return buildLineupDesk(res.panel);
    } catch (err) {
      console.error("[home:lineups]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
      return null;
    }
  })();
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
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
