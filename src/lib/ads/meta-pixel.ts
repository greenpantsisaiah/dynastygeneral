/**
 * Meta pixel rules (Isaiah decision card 2026-12-11: "Add the Meta pixel to
 * the public site now? Yes"). Pure and client-safe; the loader is
 * src/components/meta-pixel.tsx.
 *
 * What the pixel may see is decided here, once:
 *   - Only the public pages in AD_TRACKED_PATHS. Never /home, league pages,
 *     Coach, /account, /admin, or any page whose URL carries a Sleeper
 *     username (/my-league/<username>, /scout/<username>), because Meta
 *     receives the page URL.
 *   - Never a visitor who opted out ("Don't share my data", cookie
 *     AD_OPT_OUT_COOKIE) or whose browser sends Global Privacy Control.
 *   - Events carry no parameters: no email, league or username. Automatic
 *     configuration (Meta scraping buttons and form fields) is switched off.
 *
 * The privacy page states these rules; evals/meta-pixel.test.ts checks both.
 */

export const META_PIXEL_ID = "978477101809251";

/** Exact public paths the pixel loads on. Add a path only if its URL can never carry a username, email or league id. */
export const AD_TRACKED_PATHS: readonly string[] = [
  "/",
  "/pricing",
  "/how-it-works",
  "/my-league",
  "/vs-fantasypros",
  "/built-by",
  "/changelog",
  "/methodology",
];

export const AD_OPT_OUT_COOKIE = "dg_no_ad_share";

export function isAdTrackedPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return AD_TRACKED_PATHS.includes(p);
}

export function hasAdOptOut(cookieHeader: string | null | undefined): boolean {
  if (!cookieHeader) return false;
  return cookieHeader.split(";").some((c) => c.trim() === `${AD_OPT_OUT_COOKIE}=1`);
}

/** True only when the pixel may run for this visit. */
export function adShareAllowed(args: {
  pathname: string | null | undefined;
  cookie: string | null | undefined;
  globalPrivacyControl: boolean | undefined;
}): boolean {
  if (args.globalPrivacyControl === true) return false;
  if (hasAdOptOut(args.cookie)) return false;
  return isAdTrackedPath(args.pathname);
}

/** The only events the site sends to Meta. No parameters, ever. */
export type MetaPixelEvent = "PageView" | "CompleteRegistration";
