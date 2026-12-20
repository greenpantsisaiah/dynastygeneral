/**
 * Where a scout form submit lands when the browser sent it before the page's
 * script took over the form (a slow phone in Facebook's or Instagram's in-app
 * browser: on Slow 4G the form shows about 2 s before it works, Dec 20).
 * The form posts here as a plain GET; this builds the same URL the script
 * would have opened. Pure, so the eval checks it without a server.
 */

/** Sections of the result page a landing may open at (`ScoutUsernameForm` `hash`). */
export const SCOUT_SECTIONS = ["you", "offseason"] as const;

/** The landings that send a scout form here, so a blank submit goes back to the right one. */
const LANDINGS = new Set(["/my-league", "/team-type", "/offseason"]);

export function scoutGoUrl(args: { username: string | null; at: string | null; referer: string | null; origin: string }): string {
  let landing = "/my-league";
  let search = "";
  try {
    const ref = args.referer ? new URL(args.referer) : null;
    if (ref && ref.origin === args.origin) {
      if (LANDINGS.has(ref.pathname)) landing = ref.pathname;
      // The ad's utm tags ride along, as the script path keeps window.location.search.
      const keep = new URLSearchParams();
      for (const [k, v] of ref.searchParams) if (k !== "username") keep.append(k, v);
      const s = keep.toString();
      search = s ? `?${s}` : "";
    }
  } catch {
    // An unreadable referer only costs the tags.
  }
  const name = (args.username ?? "").trim().replace(/^@/, "");
  if (!name) return `${landing}${search}`;
  const at = (SCOUT_SECTIONS as readonly string[]).includes(args.at ?? "") ? `#${args.at}` : "";
  return `/my-league/${encodeURIComponent(name)}${search}${at}`;
}
