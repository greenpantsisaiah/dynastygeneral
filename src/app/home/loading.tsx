import { BuildingPage, HOME_BUILD_STEPS } from "@/components/home/building-page";

export default function HomeLoading() {
  return <BuildingPage title="Building your teams" note="Each league adds a few seconds; several take about 15." steps={HOME_BUILD_STEPS} />;
}
