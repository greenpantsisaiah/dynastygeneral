import { ImageResponse } from "next/og";
import { readMapQuery } from "@/lib/strategy/build/map-image";
import { BUILD_DOTS, mapBandLines, mapPoint, placeLabels } from "@/lib/strategy/build/geometry";

/**
 * The brief's build map (Isaiah, 2026-12-05): a PNG of the reader's leagues,
 * since Gmail strips inline SVG. It draws only the signed payload the brief
 * built at send time (map-image.ts); a bad signature gets a 400, never an image.
 */

export const runtime = "nodejs";

const W = 1104;
const H = 760;
const PAD = { l: 78, r: 24, t: 24, b: 96 };
const PW = W - PAD.l - PAD.r;
const PH = H - PAD.t - PAD.b;
const INK = "#1F2937";
const MUTE = "#6B7280";
const RULE = "#D6D3CC";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const p = readMapQuery(url.searchParams.get("d"), url.searchParams.get("s"));
  if (!p) {
    console.error("[build-map:img]", "bad or unsigned payload", url.searchParams.get("d")?.length ?? 0);
    return new Response("Bad map", { status: 400 });
  }
  try {
    const at = (a10: number, s1000: number) => {
      const q = mapPoint(a10 / 10, s1000 / 1000);
      return { x: PAD.l + q.x * PW, y: PAD.t + q.y * PH };
    };
    const lines = mapBandLines();
    const mine = p.m.map(([a, s, c, label]) => ({ ...at(a, s), color: BUILD_DOTS[c] ?? BUILD_DOTS[0], label }));
    const LINE = 30;
    const spots = placeLabels(mine, { left: PAD.l + 4, top: PAD.t + 2, right: PAD.l + PW - 4, bottom: PAD.t + PH - 2 }, 13.5, LINE);
    return new ImageResponse(
      (
        <div style={{ width: W, height: H, display: "flex", position: "relative", backgroundColor: "#FBFAF7", fontFamily: "sans-serif" }}>
          <div style={{ position: "absolute", left: PAD.l, top: PAD.t, width: PW, height: PH, border: `2px solid ${RULE}`, display: "flex" }} />
          {lines.ageX.map((x, i) => (
            <div key={`a${i}`} style={{ position: "absolute", left: PAD.l + x * PW, top: PAD.t, width: 2, height: PH, backgroundColor: RULE, display: "flex" }} />
          ))}
          {lines.starY.map((y, i) => (
            <div key={`s${i}`} style={{ position: "absolute", left: PAD.l, top: PAD.t + y * PH, width: PW, height: 2, backgroundColor: RULE, display: "flex" }} />
          ))}
          {[
            { t: "Young", x: lines.ageX[0] / 2 },
            { t: "Prime", x: (lines.ageX[0] + lines.ageX[1]) / 2 },
            { t: "Veteran", x: (lines.ageX[1] + 1) / 2 },
          ].map((b) => (
            <div key={b.t} style={{ position: "absolute", left: PAD.l + b.x * PW - 60, top: H - PAD.b + 12, width: 120, display: "flex", justifyContent: "center", fontSize: 24, color: MUTE }}>{b.t}</div>
          ))}
          {[
            { t: "Stars", y: lines.starY[0] / 2 },
            { t: "Even", y: (lines.starY[0] + lines.starY[1]) / 2 },
            { t: "Deep", y: (lines.starY[1] + 1) / 2 },
          ].map((b) => (
            <div key={b.t} style={{ position: "absolute", left: 4, top: PAD.t + b.y * PH - 14, width: 62, display: "flex", justifyContent: "flex-end", fontSize: 22, color: MUTE }}>{b.t}</div>
          ))}
          {p.o.map(([a, s], i) => {
            const q = at(a, s);
            return <div key={`o${i}`} style={{ position: "absolute", left: q.x - 8, top: q.y - 8, width: 16, height: 16, borderRadius: 8, backgroundColor: "#C9C6BE", display: "flex" }} />;
          })}
          {mine.map((q, i) => (
            <div key={`m${i}`} style={{ position: "absolute", left: q.x - 15, top: q.y - 15, width: 30, height: 30, borderRadius: 15, backgroundColor: q.color, border: "4px solid #FFFFFF", display: "flex" }} />
          ))}
          {mine.map((q, i) => {
            const sp = spots[i];
            const w = 300;
            return (
              <div
                key={`l${i}`}
                style={{
                  position: "absolute",
                  left: sp.align === "left" ? sp.x : sp.x - w,
                  top: sp.y - LINE / 2,
                  width: w,
                  height: LINE,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: sp.align === "left" ? "flex-start" : "flex-end",
                  fontSize: 24,
                  fontWeight: 700,
                  color: INK,
                }}
              >
                {q.label}
              </div>
            );
          })}
          <div style={{ position: "absolute", left: PAD.l, right: PAD.r, bottom: 10, display: "flex", justifyContent: "space-between", fontSize: 20, color: MUTE }}><span>Across: core age. Up: share of value in the top 3.</span><span>dynastygeneral.app</span></div>
        </div>
      ),
      { width: W, height: H, headers: { "Cache-Control": "public, max-age=604800, immutable" } },
    );
  } catch (err) {
    console.error("[build-map:img]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return new Response("Map failed", { status: 500 });
  }
}
