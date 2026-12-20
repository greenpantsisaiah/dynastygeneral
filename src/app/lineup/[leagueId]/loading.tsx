import { BuildingPage, LINEUP_BUILD_STEPS } from "@/components/home/building-page";

/** The Game Day email's lineup link waits on loadLineupPanel; show the work, not a frozen email (#758). */
export default function LineupLoading() {
  return <BuildingPage title="Checking your lineup" note="One league takes a few seconds." steps={LINEUP_BUILD_STEPS} />;
}
