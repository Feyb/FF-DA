import { formatDate } from "@angular/common";

export function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

export function signed(value: number, decimals = 0): string {
  return `${value > 0 ? "+" : ""}${value.toFixed(decimals)}`;
}

/** "2026-12-25" as "Dec 25, 2026". */
export function dayLabel(day: string | null | undefined): string {
  return day ? formatDate(day, "mediumDate", "en-US") : "—";
}
