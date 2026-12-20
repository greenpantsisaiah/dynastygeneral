import { Hero } from "@/components/landing/hero";
import {
  AnalystsSection,
  BuildsSection,
  FinalCta,
  GameDaySection,
  HonestySection,
  LeaguesSection,
  OffseasonBriefSection,
  TuesdaySection,
} from "@/components/landing/brief-sections";
import { Waitlist } from "@/components/landing/waitlist";
import { FounderStoryPage } from "@/components/landing/founder-story";
import { armForSeason, type MessageArm } from "@/lib/landing/message-test";
import type { LandingRead } from "@/lib/landing/season-lead";

/**
 * Everything the homepage mounts under the site nav, one component so the
 * season eval renders the whole page, not just the hero (design-qa on #808).
 * In the offseason the game-day and Tuesday sections give way to the
 * offseason brief section, and arm A (start and sit calls) stands down.
 */
export function HomeBody({
  arm: armIn,
  read,
  shortPhoneSub,
}: {
  arm: MessageArm | null;
  read: LandingRead;
  shortPhoneSub: boolean;
}) {
  const { season, offseasonCard } = read;
  const arm = armForSeason(armIn, season);
  if (arm?.kind === "founder") {
    // Arm D (Isaiah's bet, 2026-12-09): the founder-story page, same form and button.
    return (
      <main className="flex-1">
        <FounderStoryPage arm={arm} season={season} offseasonCard={offseasonCard} />
      </main>
    );
  }
  return (
    <main className="flex-1">
      <Hero shortPhoneSub={shortPhoneSub} arm={arm} season={season} offseasonCard={offseasonCard} />
      {/* After the rollover the hero shows the Couch GMs team (SampleTeamType); open the map elsewhere (design-qa round 3 on #880). */}
      <BuildsSection leadWith={season === "offseason" && !offseasonCard ? 1 : 0} />
      {season === "offseason" ? (
        <OffseasonBriefSection />
      ) : (
        <>
          <GameDaySection />
          <TuesdaySection />
        </>
      )}
      <AnalystsSection />
      <LeaguesSection season={season} />
      <HonestySection />
      <FinalCta />
      <Waitlist />
    </main>
  );
}
