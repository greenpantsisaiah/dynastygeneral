/** Client-safe funnel constants (no server imports), shared by the beacon and the reports. */

/**
 * How long a visitor must have the page in front of them (visible tab) before
 * the visit reads as "stayed", in seconds (2026-12-12). Paid traffic showed
 * 1 form start in about 140 visits and the funnel could not tell a two-second
 * bounce from a visitor who read the page and left; that split decides
 * whether the fix is the audience or the offer. 10 s is the line, not a
 * measured threshold: it only has to separate a bounce from a read.
 */
export const ENGAGED_SECONDS = 10;
