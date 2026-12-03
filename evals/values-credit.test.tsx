/**
 * FantasyCalc credit (issue #360, PR #369). FantasyCalc's terms require a
 * prominent, linked "FantasyCalc" credit on every page and email that shows
 * their values, with one link outside login. The site footer is that public
 * link; the email footers carry it too (also checked in the email evals).
 * Contrast: the email link uses ink2 (#46505E), not mute, so it reads at 11px.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { Footer } from "../src/components/landing/footer";
import { FANTASYCALC_URL, valuesCreditHtml } from "../src/lib/attribution/values-credit";
import { composeWelcomeBrief } from "../src/lib/email/welcome-brief";

let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  console.log(`${ok ? "  ✓" : "  ✗"} ${name}${!ok && detail ? `\n      ${detail}` : ""}`);
  if (!ok) failed++;
}

const footer = renderToStaticMarkup(<Footer />);
check("site footer links FantasyCalc at fantasycalc.com", new RegExp(`<a[^>]*href="${FANTASYCALC_URL}"[^>]*>FantasyCalc</a>`).test(footer), footer.slice(-600));
check("site footer says the values come from FantasyCalc", /Player market values from/.test(footer));
check("site footer implies no endorsement by FantasyCalc", !/endorsed by FantasyCalc|partner(ed)? with FantasyCalc|official FantasyCalc/i.test(footer));

const html = valuesCreditHtml("#46505E");
check("email credit html links fantasycalc.com", html.includes(`href="${FANTASYCALC_URL}"`));

const w = composeWelcomeBrief({ ownerName: "x", leagues: [], items: [], appUrl: "https://a", unsubscribeUrl: "https://a/u", mailingAddress: "1 St" });
check("welcome email credit link is ink2, not mute (contrast at 11px)", w.html.includes(`<a href="${FANTASYCALC_URL}" style="color:#46505E;">FantasyCalc</a>`), w.html.slice(-800));

if (failed > 0) { console.log(`${failed} failed`); process.exit(1); }
console.log("all values-credit checks passed");
