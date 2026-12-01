/**
 * The preview notice run for the weekly-brief cron (vercel.json): the same handler,
 * in notice mode (preview to the admin list with the Hold button). A separate
 * path so the schedule needs no query string.
 */
export { GET } from "../route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;
