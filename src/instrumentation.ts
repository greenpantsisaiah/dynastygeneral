/**
 * Next.js instrumentation hook.
 *
 * 1. Counts server errors per deployed commit so the post-deploy tripwire
 *    can detect an error spike and revert (DEPLOYMENT.md "Post-deploy
 *    tripwire").
 * 2. Records every server error and every tagged console.error (the
 *    codebase's silent-catch convention) in the incident log, which the
 *    hourly incident watch turns into fix tickets
 *    (docs/team/INCIDENTS.md).
 */

import type { Instrumentation } from "next";
import { classifyRequestError } from "@/lib/ops/request-errors";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { installConsoleErrorCapture } = await import("@/lib/ops/incidents");
  installConsoleErrorCapture();
}

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  // Only our faults count. Framework control flow (notFound, redirect) and
  // requests naming a Server Action this deployment does not have (scanner
  // POSTs or deploy skew, incident #654) never reach the tripwire count or
  // the incident log: a burst of junk POSTs must not revert a good deploy.
  const kind = classifyRequestError(err);
  if (kind !== "fault") {
    if (kind === "unknown_server_action") {
      // Untagged on purpose: visible in Vercel logs, not an incident.
      console.warn("unknown server action request", request?.method ?? "", request?.path?.split("?")[0] ?? "");
    }
    return;
  }
  const digest = (err as { digest?: unknown }).digest;
  if (process.env.NEXT_RUNTIME === "edge") return;
  const { recordServerError } = await import("@/lib/ops/error-counter");
  const { recordIncident } = await import("@/lib/ops/incidents");
  const e = err as Error;
  await Promise.all([
    recordServerError(),
    recordIncident({
      source: "server_error",
      key: context?.routePath ?? "unknown-route",
      message: e?.message ?? String(err),
      context: {
        path: request?.path?.split("?")[0] ?? null,
        route_type: context?.routeType ?? null,
        digest: typeof digest === "string" ? digest : null,
        stack: e?.stack ? e.stack.split("\n").slice(0, 4).join(" | ") : null,
      },
    }),
  ]);
};
