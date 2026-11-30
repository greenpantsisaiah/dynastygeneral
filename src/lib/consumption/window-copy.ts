/**
 * Voice A copy for usage caps. Client-safe (no Redis import), so the
 * API routes, the Coach cap banner, and the usage meter render the
 * same words.
 */

export type CapWindowName = "day" | "week";
export type CapReasonName = "count" | "spend";

export function capWindowCopy(window: CapWindowName): {
  /** "Daily" | "Weekly" */
  adjective: string;
  /** "today" | "this week" */
  period: string;
  /** Full reset sentence. */
  reset: string;
  /** Reset phrase for a header line, no trailing period. */
  resetShort: string;
} {
  return window === "week"
    ? {
        adjective: "Weekly",
        period: "this week",
        reset: "Resets Monday at midnight UTC.",
        resetShort: "Resets Monday, midnight UTC",
      }
    : {
        adjective: "Daily",
        period: "today",
        reset: "Resets at midnight UTC.",
        resetShort: "Resets midnight UTC",
      };
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "December 1": the first day of the next UTC month, when the free spend ceiling resets. */
export function nextMonthResetLabel(now: Date = new Date()): string {
  const next = (now.getUTCMonth() + 1) % 12;
  return `${MONTHS[next]} 1`;
}

/**
 * Label + message for a cap hit. A count hit names the count and the
 * window reset. A spend hit (the free monthly ceiling, which can fire
 * while the count is under cap) never prints "cap reached" with a count
 * below the cap; it names the monthly limit and its reset date.
 */
export function capHitCopy(args: {
  featureLabel: string;
  window: CapWindowName;
  reason: CapReasonName | undefined;
  used: number;
  cap: number;
  now?: Date;
}): { label: string; message: string } {
  if (args.reason === "spend") {
    return {
      label: "Monthly free limit reached",
      message: `This account used its free model allowance for the month. ${args.featureLabel} resumes ${nextMonthResetLabel(args.now)} at midnight UTC.`,
    };
  }
  const w = capWindowCopy(args.window);
  return {
    label: `${w.adjective} cap reached`,
    message: `${w.adjective} ${args.featureLabel} cap reached (${args.used}/${args.cap}). ${w.reset}`,
  };
}
