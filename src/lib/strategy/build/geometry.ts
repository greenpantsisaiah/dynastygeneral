/**
 * Where a build sits on the map: one projection for the email image and the
 * live /home map, so a dot lands in the same place on both. Client-safe (no
 * node imports).
 *
 * x: value-weighted age, younger on the left. y: top-3 share, stars at the top.
 */

import { BUILD_AGE_BANDS, BUILD_STAR_BANDS } from "./bands";

/** Zoomed to where real rosters sit (the fixture runs 23.3 to 29.6 and 0.30 to 0.55); outliers pin to the edge. */
export const MAP_AGE_RANGE: readonly [number, number] = [23, 29];
export const MAP_STAR_RANGE: readonly [number, number] = [0.28, 0.56];

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** 0..1 across, 0..1 down (0 = top). */
export function mapPoint(age: number, topShare: number): { x: number; y: number } {
  const x = clamp01((age - MAP_AGE_RANGE[0]) / (MAP_AGE_RANGE[1] - MAP_AGE_RANGE[0]));
  const y = 1 - clamp01((topShare - MAP_STAR_RANGE[0]) / (MAP_STAR_RANGE[1] - MAP_STAR_RANGE[0]));
  return { x, y };
}

/** The band lines the words come from, in the same 0..1 space. */
export function mapBandLines(): { ageX: [number, number]; starY: [number, number] } {
  return {
    ageX: [mapPoint(BUILD_AGE_BANDS[0], 0.4).x, mapPoint(BUILD_AGE_BANDS[1], 0.4).x],
    starY: [mapPoint(25, BUILD_STAR_BANDS[1]).y, mapPoint(25, BUILD_STAR_BANDS[0]).y],
  };
}

/** Each league's dot color: the plan leagues keep their plan-section color, the rest take the next unused ones. */
/** Eight hues that stay apart on a phone (design-qa #441: two purples, two blues and two oranges read as pairs). */
export const BUILD_DOTS = ["#B91C1C", "#047857", "#D97706", "#1D4ED8", "#DB2777", "#6D28D9", "#0891B2", "#57534E"];

/**
 * Label boxes for the image's named dots: right of the dot, else left, else
 * nudged up or down, so no two labels overlap. Pixel space; charW is the
 * average glyph width at the label's font size.
 */
export function placeLabels(
  pts: Array<{ x: number; y: number; label: string }>,
  box: { left: number; top: number; right: number; bottom: number },
  charW: number,
  lineH: number,
  gap = 20,
): Array<{ x: number; y: number; align: "left" | "right" }> {
  const placed: Array<{ l: number; t: number; r: number; b: number }> = [];
  const hit = (a: { l: number; t: number; r: number; b: number }) => placed.some((p) => a.l < p.r && a.r > p.l && a.t < p.b && a.b > p.t);
  const order = pts.map((p, i) => ({ p, i })).sort((a, b) => a.p.y - b.p.y);
  const out: Array<{ x: number; y: number; align: "left" | "right" }> = new Array(pts.length);
  for (const { p, i } of order) {
    const w = p.label.length * charW;
    const tries: Array<{ dx: 1 | -1; dy: number }> = [];
    for (const dy of [0, -1, 1, -2, 2]) for (const dx of [1, -1] as const) tries.push({ dx, dy });
    let chosen: { x: number; y: number; align: "left" | "right"; r: { l: number; t: number; r: number; b: number } } | null = null;
    for (const t of tries) {
      const y = p.y + t.dy * lineH;
      const l = t.dx === 1 ? p.x + gap : p.x - gap - w;
      const r = { l, t: y - lineH / 2, r: l + w, b: y + lineH / 2 };
      if (r.l < box.left || r.r > box.right || r.t < box.top || r.b > box.bottom || hit(r)) continue;
      chosen = { x: t.dx === 1 ? l : l + w, y, align: t.dx === 1 ? "left" : "right", r };
      break;
    }
    if (!chosen) {
      const l = p.x + gap;
      chosen = { x: l, y: p.y, align: "left", r: { l, t: p.y - lineH / 2, r: l + w, b: p.y + lineH / 2 } };
    }
    placed.push(chosen.r);
    out[i] = { x: chosen.x, y: chosen.y, align: chosen.align };
  }
  return out;
}
