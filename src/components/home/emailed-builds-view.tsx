import Link from "next/link";
import { SiteNav } from "@/components/site-nav";
import { BuildMap } from "@/components/home/build-map";
import type { MapPayload } from "@/lib/strategy/build/map-image";
import { BUILD_DOTS } from "@/lib/strategy/build/geometry";
import { ageBandOf, starBandOf, unpackRooms, type TeamBuild, type RoomRead, type BuildPos } from "@/lib/strategy/build/bands";

/**
 * Signed-out view of the brief's build map: the reader's teams with the
 * email's words, the other rosters as dots, plus sign-in. Shows only what
 * the signed payload carried (map-image.ts); no account or league data.
 */
export function EmailedBuildsView({ payload, loginHref, signedIn = false }: { payload: MapPayload; loginHref: string; signedIn?: boolean }) {
  const build = (age: number, topShare: number, rosterId: number, isMe: boolean, nameLine = "", packed = ""): TeamBuild => {
    const rs = unpackRooms(packed);
    const rooms = Object.fromEntries(
      (["QB", "RB", "WR", "TE"] as BuildPos[]).map((pos, i) => [pos, { pos, rank: rs?.[i].rank ?? 0, of: 0, share: 0, index: 1, level: rs?.[i].level ?? "middle" } satisfies RoomRead]),
    ) as Record<BuildPos, RoomRead>;
    return { rosterId, label: "", isMe, age, topShare, ageBand: ageBandOf(age), starBand: starBandOf(topShare), rooms, lead: null, light: [], nameLine, top: [] };
  };
  const leagues = [
    ...payload.m.map(([a, s, c, label, line, packed], i) => ({ leagueId: `m${i}`, leagueName: label, oneSeason: false, dot: BUILD_DOTS[c] ?? BUILD_DOTS[0], href: signedIn ? "/home" : loginHref, builds: [build(a / 10, s / 1000, i, true, line, packed)] })),
    { leagueId: "others", leagueName: "", oneSeason: false, dot: "#A8A49B", href: signedIn ? "/home" : loginHref, builds: payload.o.map(([a, s], i) => build(a / 10, s / 1000, 1000 + i, false)) },
  ];
  return (
    <>
      <SiteNav />
      <main className="flex-1 bg-background">
        <div className="border-b border-accent/30 bg-accent/10">
          <div className="mx-auto flex max-w-3xl flex-col gap-2 px-6 py-3 text-sm">
            <p className="text-foreground">
              This is the map your email drew. Tap one of your teams to see its build and how each room ranks in its league.
              {signedIn ? "" : " Sign in to see this week's moves."}
            </p>
            <Link href={signedIn ? "/home" : loginHref} className="font-semibold text-accent underline">
              {signedIn ? "This week's moves" : "Sign in"}
            </Link>
          </div>
        </div>
        <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-7 sm:px-6">
          <BuildMap leagues={leagues} othersTappable={false} />
        </div>
      </main>
    </>
  );
}

