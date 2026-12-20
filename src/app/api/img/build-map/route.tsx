import { ImageResponse } from "next/og";
import { readMapQueryWhy, type MapPayload } from "@/lib/strategy/build/map-image";
import { IMAGE_MAP, imageMapLayout, leaderLine, mapBandLines } from "@/lib/strategy/build/geometry";

/**
 * The brief's build map (Isaiah, 2026-12-05): a PNG of the reader's leagues,
 * since Gmail strips inline SVG. It draws only the signed payload the brief
 * built at send time (map-image.ts); a bad signature gets a 400, never an image.
 */

export const runtime = "nodejs";

const PROBE_PAYLOAD: MapPayload = {
  o: [[240, 380], [255, 420], [262, 460], [270, 400], [281, 350]],
  m: [
    [250, 470, 0, "Probe League", "Young, WR-led, stars, light at RB", "e1,s4,m6,l10"],
    [268, 390, 1, "Probe Two", "Prime, deep, no Elite room", "m5,m6,s3,m7"],
  ],
};

const { W, H, PAD, LINE } = IMAGE_MAP;
const PW = W - PAD.l - PAD.r;
const PH = H - PAD.t - PAD.b;
const INK = "#1F2937";
const MUTE = "#6B7280";
const RULE = "#D6D3CC";

export async function GET(req: Request) {
  const url = new URL(req.url);
  // The hourly incident watch draws a fixed sample (no user data) to prove the renderer and its fonts still work.
  const read = url.searchParams.get("probe") === "1" ? { payload: PROBE_PAYLOAD } : readMapQueryWhy(url.searchParams.get("d"), url.searchParams.get("s"));
  if (!("payload" in read)) {
    // The reason is part of the message, so each cause opens its own incident (#533 logged only the length).
    console.error("[build-map:img]", `refused map payload: ${read.reason}`, `d ${url.searchParams.get("d")?.length ?? 0} chars, s ${url.searchParams.get("s")?.length ?? 0} chars`);
    return new Response("Bad map", { status: 400 });
  }
  const p = read.payload;
  // v=thumb: the welcome's small map beside the rank bars (about 150px wide), so
  // three large words and large dots, no band words or labels (design-qa on #838).
  const thumb = url.searchParams.get("v") === "thumb";
  try {
    const lines = mapBandLines();
    const { at, mine, spots } = imageMapLayout(p.m);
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
          {thumb && (
            <>
              <div style={{ position: "absolute", left: PAD.l, top: H - PAD.b + 6, display: "flex", fontSize: 100, color: MUTE }}>younger</div>
              <div style={{ position: "absolute", left: W - PAD.r - 250, top: H - PAD.b + 6, width: 250, display: "flex", justifyContent: "flex-end", fontSize: 100, color: MUTE }}>older</div>
              <div style={{ position: "absolute", left: W - PAD.r - 400, top: PAD.t + 6, width: 380, display: "flex", justifyContent: "flex-end", fontSize: 100, color: MUTE }}>stars ↑</div>
            </>
          )}
          {!thumb && [
            { t: "Young", x: lines.ageX[0] / 2 },
            { t: "Prime", x: (lines.ageX[0] + lines.ageX[1]) / 2 },
            { t: "Veteran", x: (lines.ageX[1] + 1) / 2 },
          ].map((b) => (
            <div key={b.t} style={{ position: "absolute", left: PAD.l + b.x * PW - 90, top: H - PAD.b + 10, width: 180, display: "flex", justifyContent: "center", fontSize: 36, color: MUTE }}>{b.t}</div>
          ))}
          {!thumb && [
            { t: "Stars", y: lines.starY[0] / 2 },
            { t: "Even", y: (lines.starY[0] + lines.starY[1]) / 2 },
            { t: "Deep", y: (lines.starY[1] + 1) / 2 },
          ].map((b) => (
            <div key={b.t} style={{ position: "absolute", left: 2, top: PAD.t + b.y * PH - 22, width: 108, display: "flex", justifyContent: "flex-end", fontSize: 34, color: MUTE }}>{b.t}</div>
          ))}
          {p.o.map(([a, s], i) => {
            const q = at(a, s);
            const r = thumb ? 40 : 10;
            return <div key={`o${i}`} style={{ position: "absolute", left: q.x - r, top: q.y - r, width: r * 2, height: r * 2, borderRadius: r, backgroundColor: thumb ? "#B8B4AA" : "#C9C6BE", display: "flex" }} />;
          })}
          {!thumb && <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: "absolute", left: 0, top: 0 }}>
            {mine.map((q, i) => {
              if (!spots[i].moved) return null;
              const ln = leaderLine(q, spots[i], IMAGE_MAP.DOT_R);
              const rad = (ln.deg * Math.PI) / 180;
              return <line key={`ld${i}`} x1={ln.x} y1={ln.y} x2={ln.x + Math.cos(rad) * ln.len} y2={ln.y + Math.sin(rad) * ln.len} stroke={q.color} strokeWidth={3} />;
            })}
          </svg>}
          {mine.map((q, i) => {
            const r = thumb ? 70 : 20;
            return <div key={`m${i}`} style={{ position: "absolute", left: q.x - r, top: q.y - r, width: r * 2, height: r * 2, borderRadius: r, backgroundColor: q.color, border: `${thumb ? 12 : 4}px solid #FFFFFF`, display: "flex" }} />;
          })}
          {!thumb && mine.map((q, i) => {
            const sp = spots[i];
            const w = 420;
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
                  fontSize: 37,
                  fontWeight: 700,
                  color: INK,
                }}
              >
                {q.label}
              </div>
            );
          })}
          {!thumb && <div style={{ position: "absolute", left: PAD.l, right: PAD.r, bottom: 12, display: "flex", justifyContent: "space-between", fontSize: 30, color: MUTE }}><span>Across: core age. Up: top 3 share.</span><span>dynastygeneral.app</span></div>}
        </div>
      ),
      { width: W, height: H, headers: { "Cache-Control": "public, max-age=604800, immutable" } },
    );
  } catch (err) {
    console.error("[build-map:img]", err instanceof Error ? `${err.message}\n${err.stack}` : err);
    return new Response("Map failed", { status: 500 });
  }
}
