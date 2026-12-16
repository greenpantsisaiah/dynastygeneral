import { ScoutLoading } from "@/components/scout/scout-loading";

/** Streams before the scout loads, so the ad's one tap shows an answer at once (issue #758). */
export default function ScoutedLeagueLoading() {
  return <ScoutLoading />;
}
