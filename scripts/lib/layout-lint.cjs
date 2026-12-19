/**
 * Visual layout lint: the machine half of "does this page look broken".
 *
 * Runs inside the browser (page.evaluate(layoutLint, opts)) on any rendered
 * page or email and returns one string per problem a person would see:
 *
 *   overlap      two pieces of visible text drawn on top of each other
 *   clipped      text cut off by a box that hides its overflow (incl. "...")
 *   offscreen    text that runs past the right or left edge of the screen
 *   tiny         visible text under MIN_FONT_PX
 *   broken-text  template or code leaking into copy: undefined, NaN, null,
 *                [object Object], {{ }}, snake_case ids, "the the", " ,",
 *                empty "()", an em dash
 *   broken-image an <img> that failed to load
 *
 * An element (or any ancestor) marked data-allow-clip may clip on purpose;
 * data-allow-overlap may overlap on purpose (a chart label over a bar). Use
 * them sparingly; each one is a promise a person checked it.
 *
 * Consumers: scripts/journeys/run.cjs (every journey, both widths, on the
 * page it ends on) and scripts/check-principles.tsx (the weekly email at
 * 390px and 640px). Self-tested on every run of scripts/check-principles.tsx (a page with one of each defect must trip every kind; a clean page none).
 *
 * Self-contained on purpose: Playwright serializes the function, so it may
 * not reference anything outside its own body.
 */
function layoutLint(opts) {
  const o = Object.assign({ minFontPx: 9, max: 12 }, opts || {});
  const out = [];
  const push = (kind, msg) => {
    if (out.length < o.max) out.push(`${kind}: ${msg}`);
  };
  const short = (s) => {
    const t = (s || "").replace(/\s+/g, " ").trim();
    return t.length > 50 ? `${t.slice(0, 47)}...` : t;
  };
  const allowed = (el, attr) => !!(el && el.closest && el.closest(`[${attr}]`));
  const visible = (el) => {
    if (!el) return false;
    if (typeof el.checkVisibility === "function") {
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return false;
    } else {
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.display === "none" || cs.opacity === "0") return false;
    }
    const r = el.getBoundingClientRect();
    // Screen-reader-only text (1px boxes, clip rect) is not drawn.
    if (r.width <= 1 || r.height <= 1) return false;
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.clip && cs.clip !== "auto" && /rect\(0/.test(cs.clip)) return false;
      if (cs.clipPath && /inset\(50%|circle\(0/.test(cs.clipPath)) return false;
    }
    return true;
  };

  // The box an element's ancestors let it draw in: the intersection of every
  // ancestor that clips its overflow (null when nothing clips).
  const clipOf = (el) => {
    let c = null;
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
      const r = a.getBoundingClientRect();
      const box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      c = c ? { left: Math.max(c.left, box.left), top: Math.max(c.top, box.top), right: Math.min(c.right, box.right), bottom: Math.min(c.bottom, box.bottom) } : box;
    }
    return c;
  };
  const clipRect = (r, c) => {
    if (!c) return r;
    const left = Math.max(r.left, c.left), right = Math.min(r.right, c.right);
    const top = Math.max(r.top, c.top), bottom = Math.min(r.bottom, c.bottom);
    if (right <= left || bottom <= top) return null;
    return { left, right, top, bottom, width: right - left, height: bottom - top };
  };

  // Text boxes: one rect per rendered line of every visible text node.
  const boxes = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  const textHosts = new Set();
  while ((n = walker.nextNode())) {
    const text = n.textContent || "";
    if (!text.trim()) continue;
    const host = n.parentElement;
    if (!host || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TITLE)$/.test(host.tagName)) continue;
    if (!visible(host)) continue;
    textHosts.add(host);
    const range = document.createRange();
    range.selectNodeContents(n);
    const clip = clipOf(host);
    for (const raw of range.getClientRects()) {
      // Text scrolled out of an overflow box is not drawn: measure only the
      // part its clipping ancestors show (a chat log scrolled under the
      // page's own text read as an overlap on #763).
      const r = clipRect(raw, clip);
      if (!r || r.width < 2 || r.height < 2) continue;
      boxes.push({ node: n, host, r, text });
    }
  }

  // overlap: rects of DIFFERENT text nodes intersecting by a real amount.
  // Fixed and sticky bars sit over scrolled content by design; whether they
  // cover something at rest is the journeys' nothingFloatsOverContent check.
  const floats = (el) => {
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const p = getComputedStyle(a).position;
      if (p === "fixed" || p === "sticky") return true;
    }
    return false;
  };
  const flowBoxes = boxes.filter((b) => !floats(b.host));
  boxes.sort((a, b) => a.r.top - b.r.top);
  let overlaps = 0;
  flowBoxes.sort((a, b) => a.r.top - b.r.top);
  for (let i = 0; i < flowBoxes.length && overlaps < 4; i++) {
    const a = flowBoxes[i];
    for (let j = i + 1; j < flowBoxes.length; j++) {
      const b = flowBoxes[j];
      if (b.r.top >= a.r.bottom) break;
      if (a.node === b.node) continue;
      const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (x <= 2 || y <= 2) continue;
      // Line boxes of adjacent lines touch by a pixel or two; demand a third
      // of the shorter glyph height and some width before calling it overlap.
      const minH = Math.min(a.r.height, b.r.height);
      if (y < minH / 3 || x < 6) continue;
      if (allowed(a.host, "data-allow-overlap") || allowed(b.host, "data-allow-overlap")) continue;
      overlaps++;
      push("overlap", `"${short(a.text)}" is drawn over "${short(b.text)}"`);
      break;
    }
  }

  // clipped: a box that hides overflow and has more text than it shows.
  const seen = new Set();
  for (const host of textHosts) {
    for (let el = host, depth = 0; el && el !== document.body && depth < 4; el = el.parentElement, depth++) {
      if (seen.has(el)) break;
      const cs = getComputedStyle(el);
      const hides = (v) => v === "hidden" || v === "clip";
      const hx = hides(cs.overflowX) || cs.textOverflow === "ellipsis";
      const hy = hides(cs.overflowY) || (cs.webkitLineClamp && cs.webkitLineClamp !== "none");
      if (!hx && !hy) continue;
      seen.add(el);
      if (allowed(el, "data-allow-clip")) break;
      const cutX = hx && el.scrollWidth > el.clientWidth + 1;
      const cutY = hy && el.scrollHeight > el.clientHeight + 2;
      if ((cutX || cutY) && el.clientWidth > 0 && el.clientHeight > 0) {
        push("clipped", `"${short(el.innerText)}" is cut off (${cutX ? `${el.scrollWidth - el.clientWidth}px wide` : `${el.scrollHeight - el.clientHeight}px tall`})`);
      }
      break;
    }
  }

  // offscreen: text past the viewport edge, outside a scroll container.
  const vw = document.documentElement.clientWidth;
  const inScroller = (el) => {
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const v = getComputedStyle(a).overflowX;
      if (v === "auto" || v === "scroll") return true;
    }
    return false;
  };
  const offHosts = new Set();
  for (const b of boxes) {
    if (offHosts.has(b.host)) continue;
    if ((b.r.right > vw + 1 || b.r.left < -1) && !inScroller(b.host) && !allowed(b.host, "data-allow-clip")) {
      offHosts.add(b.host);
      push("offscreen", `"${short(b.text)}" runs ${b.r.right > vw ? Math.round(b.r.right - vw) : Math.round(-b.r.left)}px past the screen edge`);
    }
  }

  // tiny: text a phone reader cannot read.
  for (const host of textHosts) {
    let px = parseFloat(getComputedStyle(host).fontSize);
    // SVG text scales with its viewBox: measure what the reader sees.
    const svg = host.closest && host.closest("svg");
    if (svg && svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width) {
      px *= svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    }
    if (px && px < o.minFontPx) {
      push("tiny", `"${short(host.innerText || host.textContent || "")}" is ${Math.round(px * 10) / 10}px`);
      break;
    }
  }

  // broken-text: code or template leaking into copy.
  const BROKEN = [
    [/\bundefined\b/, "undefined"],
    [/\bNaN\b/, "NaN"],
    [/(^|[\s(:])null\b/, "null"],
    [/\[object Object\]/, "[object Object]"],
    [/\{\{|\}\}|\$\{/, "template braces"],
    [/\bInfinity\b/, "Infinity"],
    [/\b[a-z]{2,}_[a-z_]{2,}\b/, "snake_case id"],
    [/\b([A-Za-z]{2,}) \1\b/, "repeated word"],
    [/\s[,.;:](\s|$)/, "space before punctuation"],
    [/\(\s*\)/, "empty parentheses"],
    [/—/, "em dash"],
  ];
  // Read each block as a person does (innerText of the nearest block), so a
  // sentence split across links is checked whole.
  const blocks = new Set();
  for (const host of textHosts) {
    let el = host;
    while (el.parentElement && el !== document.body && /^(inline|contents)$/.test(getComputedStyle(el).display)) el = el.parentElement;
    blocks.add(el);
  }
  const brokenSeen = new Set();
  for (const el of blocks) {
    const t = el.closest("pre, code, kbd, samp") ? "" : el.innerText || "";
    for (const [re, label] of BROKEN) {
      const m = t.match(re);
      if (!m || brokenSeen.has(label)) continue;
      // Email addresses and URLs legitimately carry underscores.
      if (label === "snake_case id" && /[@/]|\.(com|app|org)/.test(t)) continue;
      // A Sleeper handle in a manager label, "Team (jeremy_sampley)", is the
      // person's real name on the platform, not a leaked field.
      if (label === "snake_case id" && new RegExp(`\\(${m[0]}\\)`).test(t)) continue;
      brokenSeen.add(label);
      push("broken-text", `${label} "${m[0].trim()}" in "${short(t.slice(Math.max(0, (m.index || 0) - 20)))}"`);
    }
  }

  for (const img of document.images) {
    if (img.complete && img.naturalWidth === 0 && visible(img)) push("broken-image", img.getAttribute("src") || "(no src)");
  }
  return out;
}

module.exports = { layoutLint };
