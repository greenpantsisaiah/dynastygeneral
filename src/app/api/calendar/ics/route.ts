/**
 * GET /api/calendar/ics?t=&d=&n= : the Game Day inactives check as an .ics
 * file (Apple Calendar, Outlook). Built from the link by buildIcs; nothing is
 * read or written.
 */

import { buildIcs } from "@/lib/email/game-day/ics";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const ics = buildIcs({ title: url.searchParams.get("t") ?? "", dates: url.searchParams.get("d") ?? "", notes: url.searchParams.get("n") ?? "", now: new Date() });
  if (!ics) {
    // A 400 with no error log. The link is public (no sign-in), so anyone can send junk here, and an
    // error log would open an incident per request. Our own emails are checked before they send
    // (lintCalendarLinks in the Game Day content lint), so a bad link we wrote never reaches here.
    return new Response("That calendar link is not valid.", { status: 400, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  return new Response(ics, { headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'attachment; filename="inactives-check.ics"', "cache-control": "public, max-age=3600" } });
}
