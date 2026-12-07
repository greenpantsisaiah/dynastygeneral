/**
 * Plain-words labels for the rubric evidence stack (issue #194).
 *
 * The rubrics tag every evidence row with an internal signal id
 * (`personnel_12_rate`, `ktc_value`, `rb_role_tier:lead_back`). Those
 * ids are engine vocabulary; a reader sees them as a debug dump. Every
 * surface that prints an evidence row goes through `evidenceLabel`, the
 * one label map. An id with no label returns null and the row is not
 * shown, so a new rubric signal can never leak its raw id onto a page.
 *
 * Contributions are points on the same 0 to 100 value scale the point
 * estimate uses, so a surface prints them as "+3.2 pts".
 *
 * Locked by evals/rubric-evidence-labels.test.ts: every id a rubric can
 * emit (parsed from the rubric sources) has a label here.
 */

export const EVIDENCE_LABELS: Record<string, string> = {
  // Market prior
  ktc_value: "Trade market value",
  rank_fallback: "Market rank (no trade value yet)",
  adp: "Draft market (ADP)",
  search_rank: "Sleeper rank (no trade value yet)",
  neutral_fallback: "Position baseline",

  // Age
  age_curve: "Age",
  qb_tier_conditional_aging: "Age, for a QB at his level",

  // RB role
  "rb_role_tier:strict_bellcow": "Workhorse role (over 70% of snaps)",
  "rb_role_tier:bellcow": "Lead role (60 to 70% of snaps)",
  "rb_role_tier:lead_back": "Lead back",
  "rb_role_tier:committee_member": "Committee back (value capped at 60)",
  "rb_role_tier:starter_uncertain": "Starting job unclear (value capped at 60)",
  "rb_role_tier:passdown": "Passing-down back",
  rb_cliff_breaker: "Workhorse holding up past the age cliff",
  passdown_complement: "Shares work with a passing-down back",
  rb_traded_to_role: "Traded into a starting job",

  // Coaching, scheme, line
  oc_continuity: "Same offensive coordinator",
  oc_continuity_te: "Same offensive coordinator",
  oc_first_year: "New offensive coordinator",
  oc_first_year_te_penalty: "New offensive coordinator",
  first_time_hc_tier1_qb: "First-time head coach",
  staff_novelty: "New coaching staff",
  scheme_pass_heavy: "Pass-heavy offense",
  pass_rate_neutral: "Team pass rate",
  personnel_12_rate: "Two-TE sets",
  ol_grade_pass: "Pass blocking",
  ol_continuity: "Offensive line kept together",
  rookie_ol_starters: "Rookies starting on his line",

  // Usage
  route_participation: "Routes run on dropbacks",
  route_participation_floor: "Few routes run (part-time role)",

  // Breakout and history patterns
  late_round_qb_hit: "Late-round QB breakout pattern",
  rookie_wr_year1_breakout: "Rookie WR breakout pattern",
  aging_wr_sustaining: "Veteran WR holding his role",
  te_early_breakout: "Early TE breakout pattern",
  te_rookie_penalty: "Rookie TE learning curve",
  compounding_news: "Stacked offseason news",
  contract_year: "Contract year",
};

/** Plain-words label for an evidence signal id, or null when unknown. */
export function evidenceLabel(signal: string): string | null {
  return EVIDENCE_LABELS[signal] ?? null;
}

/**
 * Rows worth printing: labelled, and moving the number by at least a
 * tenth of a point (a "+0.0" row tells the reader nothing). Largest
 * first.
 */
export function visibleEvidence<
  T extends { signal: string; contribution: number },
>(stack: T[], limit = 3): Array<T & { label: string }> {
  return stack
    .filter((e) => Math.abs(e.contribution) >= 0.05)
    .map((e) => ({ ...e, label: evidenceLabel(e.signal) }))
    .filter((e): e is T & { label: string } => e.label != null)
    .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
    .slice(0, limit);
}
