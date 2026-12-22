import { NextResponse, type NextRequest } from "next/server";
import { scoutGoUrl } from "@/lib/scout/scout-go";

/**
 * The scout form's no-script fallback (`ScoutUsernameForm` action). A tap
 * before the page's script loads used to reload the landing with what the
 * visitor typed thrown away; now it opens their league.
 */
export function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const to = scoutGoUrl({ username: q.get("username"), at: q.get("at"), referer: req.headers.get("referer"), origin: req.nextUrl.origin });
  // Not a fault, so no incident: a count of how often visitors beat the script.
  console.info("[scout-go] pre-script submit", to.startsWith("/my-league/") ? "with username" : "blank");
  return NextResponse.redirect(new URL(to, req.nextUrl.origin), 303);
}
