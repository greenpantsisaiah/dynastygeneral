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

export interface PlacedLabel {
  /** The label's anchor: its left edge when align is left, its right edge when align is right. */
  x: number;
  y: number;
  align: "left" | "right";
  /** True when the label sits above or below its dot's row: draw a leader line from the dot to (x, y). */
  moved: boolean;
}

/**
 * Label boxes for the named dots: right of the dot, else left, else nudged
 * up or down. No label overlaps another label or covers another named dot
 * (design-qa #441: a label that sat against another team's dot read as that
 * team). A moved label gets a leader line back to its own dot.
 */
export function placeLabels(
  pts: Array<{ x: number; y: number; label: string }>,
  box: { left: number; top: number; right: number; bottom: number },
  charW: number,
  lineH: number,
  gap = 20,
  dotR = 12,
): PlacedLabel[] {
  type Rect = { l: number; t: number; r: number; b: number };
  const onSeg = (g: [number, number, number, number], q: Rect) =>
    Array.from({ length: 24 }, (_, k) => (k + 0.5) / 24).some((f) => {
      const sx = g[0] + (g[2] - g[0]) * f;
      const sy = g[1] + (g[3] - g[1]) * f;
      return sx > q.l && sx < q.r && sy > q.t && sy < q.b;
    });
  const dots: Rect[] = pts.map((p) => ({ l: p.x - dotR, t: p.y - dotR, r: p.x + dotR, b: p.y + dotR }));
  const over = (a: Rect, b: Rect) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
  const gapTo = (r: Rect, d: { x: number; y: number }) => Math.hypot(Math.max(r.l - d.x, 0, d.x - r.r), Math.max(r.t - d.y, 0, d.y - r.b));
  const rows = [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6, 6];

  // Greedy in one order: each label takes its first clean slot (nearest rows first), else its least-bad one.
  function inOrder(order: number[]): { out: PlacedLabel[]; cost: number } {
    const placed: Rect[] = [];
    const leaders: Array<[number, number, number, number]> = [];
    const out: PlacedLabel[] = new Array(pts.length);
    let cost = 0;
    for (const i of order) {
      const p = pts[i];
      const w = p.label.length * charW;
      let best: { c: PlacedLabel & { r: Rect }; score: number; hits: number } | null = null;
      for (const dy of rows) {
        for (const dx of [1, -1] as const) {
          const y = p.y + dy * lineH;
          const l = dx === 1 ? p.x + gap : p.x - gap - w;
          const r = { l, t: y - lineH / 2, r: l + w, b: y + lineH / 2 };
          if (r.l < box.left || r.r > box.right || r.t < box.top || r.b > box.bottom) continue;
          const seg: [number, number, number, number] = [p.x, p.y, dx === 1 ? l - 4 : l + w + 4, y];
          const crosses = (q: Rect) => dy !== 0 && onSeg(seg, q);
          // A label with no leader must read as its own dot's: no other named dot nearer to it.
          const nearer = dy === 0 && pts.some((q, j) => j !== i && gapTo(r, q) < gapTo(r, p)) ? 1 : 0;
          // A dot that overlaps this one (two teams with nearly the same build, #485: Europa and Finders Keepers
          // 16 px apart) sits on every leader out of it, so only the label box is held against it.
          const hits =
            placed.filter((q) => over(r, q) || crosses(q)).length +
            dots.filter((d, j) => j !== i && (over(r, d) || (crosses(d) && !over(d, dots[i])))).length +
            leaders.filter((g) => onSeg(g, r)).length +
            nearer;
          const score = hits * 1000 + Math.abs(dy) * 10 + (dx === 1 ? 0 : 1);
          if (!best || score < best.score) best = { c: { x: dx === 1 ? l : l + w, y, align: dx === 1 ? "left" : "right", moved: dy !== 0, r }, score, hits };
          if (hits === 0) break;
        }
        if (best && best.hits === 0) break;
      }
      const c = best?.c ?? { x: p.x + gap, y: p.y, align: "left" as const, moved: false, r: { l: p.x + gap, t: p.y - lineH / 2, r: p.x + gap + w, b: p.y + lineH / 2 } };
      cost += best?.score ?? 1000;
      placed.push(c.r);
      if (c.moved) leaders.push([p.x, p.y, c.align === "left" ? c.r.l - 4 : c.r.r + 4, c.y]);
      out[i] = { x: c.x, y: c.y, align: c.align, moved: c.moved };
    }
    return { out, cost };
  }

  // Greedy depends on order, so try the top-down order plus a fixed set of shuffles and keep the cheapest (deterministic).
  const base = pts.map((_, i) => i).sort((a, b) => pts[a].y - pts[b].y);
  let best = inOrder(base);
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 300 && best.cost >= 1000; k++) {
    const order = [...base];
    for (let j = order.length - 1; j > 0; j--) {
      const r = Math.floor(rand() * (j + 1));
      [order[j], order[r]] = [order[r], order[j]];
    }
    const t = inOrder(order);
    if (t.cost < best.cost) best = t;
  }
  return best.out;
}

/** A leader from a dot to its moved label, as a start point, length and angle (degrees). */
export function leaderLine(dot: { x: number; y: number }, l: PlacedLabel, dotR: number): { x: number; y: number; len: number; deg: number } {
  const ex = l.x + (l.align === "left" ? -4 : 4);
  const dx = ex - dot.x;
  const dy = l.y - dot.y;
  const d = Math.hypot(dx, dy) || 1;
  const sx = dot.x + (dx / d) * dotR;
  const sy = dot.y + (dy / d) * dotR;
  return { x: sx, y: sy, len: Math.max(0, d - dotR), deg: (Math.atan2(dy, dx) * 180) / Math.PI };
}

/** The email image's frame (2x of its 552 px display width) and its named-dot layout; the route draws exactly this. */
export const IMAGE_MAP = { W: 1104, H: 820, PAD: { l: 120, r: 20, t: 20, b: 130 }, LINE: 44, CHAR_W: 20.5, GAP: 28, DOT_R: 22 } as const;

export function imageMapLayout(m: Array<[number, number, number, string, ...unknown[]]>): {
  at: (a10: number, s1000: number) => { x: number; y: number };
  mine: Array<{ x: number; y: number; color: string; label: string }>;
  spots: PlacedLabel[];
} {
  const { W, H, PAD } = IMAGE_MAP;
  const PW = W - PAD.l - PAD.r;
  const PH = H - PAD.t - PAD.b;
  const at = (a10: number, s1000: number) => {
    const q = mapPoint(a10 / 10, s1000 / 1000);
    return { x: PAD.l + q.x * PW, y: PAD.t + q.y * PH };
  };
  const mine = m.map(([a, s, c, label]) => ({ ...at(a, s), color: BUILD_DOTS[c] ?? BUILD_DOTS[0], label }));
  const spots = placeLabels(mine, { left: PAD.l + 4, top: PAD.t + 2, right: PAD.l + PW - 4, bottom: PAD.t + PH - 2 }, IMAGE_MAP.CHAR_W, IMAGE_MAP.LINE, IMAGE_MAP.GAP, IMAGE_MAP.DOT_R);
  return { at, mine, spots };
}
