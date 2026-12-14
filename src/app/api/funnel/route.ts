import { checkRateLimit, clientIpFrom } from "@/lib/ratelimit";
import { parseClientFunnelEvent, recordFunnelEvent } from "@/lib/growth/funnel";

/**
 * Client funnel beacon (issue #231): landing_view, signup_form_start,
 * signup_submit. Always answers 204 so a failure can never reach the page.
 * Per-IP rate limited; no PII is read or stored (see lib/growth/funnel.ts).
 * Automated browsers (headless, crawlers, `navigator.webdriver`) are
 * dropped here (`isAutomatedVisit`); the user agent is read, never stored.
 */
export async function POST(req: Request) {
  try {
    const rate = await checkRateLimit("funnel", clientIpFrom(req));
    if (!rate.allowed) return new Response(null, { status: 204 });
    const json: unknown = await req.json().catch(() => null);
    const row = parseClientFunnelEvent(json, req.headers.get("user-agent"));
    if (row) await recordFunnelEvent(row);
  } catch (err) {
    console.error(
      "[funnel:route]",
      err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err),
    );
  }
  return new Response(null, { status: 204 });
}
