/**
 * The inactives check as an .ics file, for Apple Calendar and Outlook
 * (Game Day option A, Isaiah 2026-12-05: "Add 10:30 AM check to Google
 * Calendar, or Apple / Outlook"). The email links here with the same title,
 * time and notes as its Google Calendar link (moves.ts icsHref). Nothing is
 * stored; the file is built from the link, every field capped and escaped,
 * so a crafted link can only make an event in the opener's own calendar.
 */

const STAMP_RE = /^\d{8}T\d{6}Z$/;

const fold = (line: string) => {
  const out: string[] = [];
  for (let i = 0; i < line.length; i += 73) out.push((i ? " " : "") + line.slice(i, i + 73));
  return out.join("\r\n");
};
const text = (s: string, max: number) => s.slice(0, max).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** null when the dates are not "YYYYMMDDTHHMMSSZ/YYYYMMDDTHHMMSSZ" or the event runs past a day. */
export function buildIcs(args: { title: string; dates: string; notes: string; now: Date }): string | null {
  const [start, end] = args.dates.split("/");
  if (!start || !end || !STAMP_RE.test(start) || !STAMP_RE.test(end)) return null;
  const ms = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(9, 11), +s.slice(11, 13), +s.slice(13, 15));
  const len = ms(end) - ms(start);
  if (!(len > 0 && len <= 86_400_000)) return null;
  const stamp = args.now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Dynasty General//Game Day//EN",
    "BEGIN:VEVENT",
    `UID:inactives-${start}@dynastygeneral.app`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    fold(`SUMMARY:${text(args.title || "Inactives check (Dynasty General)", 120)}`),
    fold(`DESCRIPTION:${text(args.notes, 2000)}`),
    "BEGIN:VALARM",
    "TRIGGER:-PT5M",
    "ACTION:DISPLAY",
    "DESCRIPTION:Inactives check",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

/**
 * Send-time guard: every /api/calendar/ics link in an email must build a file.
 * A bad link we wrote is caught here, before the email sends (the content lint
 * holds the broadcast and logs it), so the public route can answer a bad link
 * with a plain 400 and no incident: a junk request from anyone is not our bug.
 */
export function lintCalendarLinks(html: string, now: Date): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/href="([^"]*\/api\/calendar\/ics\?[^"]*)"/g)) {
    const href = m[1].replace(/&amp;/g, "&");
    let q: URLSearchParams;
    try {
      q = new URL(href).searchParams;
    } catch {
      out.push(`calendar link is not a valid URL (${href.slice(0, 80)})`);
      continue;
    }
    if (!buildIcs({ title: q.get("t") ?? "", dates: q.get("d") ?? "", notes: q.get("n") ?? "", now })) out.push(`calendar link would not build a calendar file (dates "${(q.get("d") ?? "").slice(0, 40)}")`);
  }
  return out;
}
