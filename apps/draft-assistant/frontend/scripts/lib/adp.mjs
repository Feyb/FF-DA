/** ADP older than this says nothing about the current player pool. */
export const MAX_ADP_AGE_DAYS = 365;

/**
 * FFC answers a request for the current year with its last list, which for dynasty and rookie
 * drafts is years old.
 */
export function isCurrentAdp(meta, now = new Date()) {
  const end = Date.parse(meta?.end_date ?? "");
  if (Number.isNaN(end)) return true;
  return now.getTime() - end <= MAX_ADP_AGE_DAYS * 86_400_000;
}
