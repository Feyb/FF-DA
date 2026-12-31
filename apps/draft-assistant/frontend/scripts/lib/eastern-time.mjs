const EASTERN = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
});

/** Eastern wall-clock time of an instant, expressed as if it were UTC (epoch ms). */
function easternWallClock(epochMs) {
  const p = Object.fromEntries(
    EASTERN.formatToParts(epochMs).map((x) => [x.type, Number(x.value)]),
  );
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}

/**
 * nflverse `gameday` (YYYY-MM-DD) + `gametime` (HH:MM, US Eastern) → ISO UTC.
 * Null when the time is missing (not scheduled yet).
 */
export function easternToIso(gameday, gametime) {
  const wall = Date.parse(`${gameday}T${gametime}:00Z`);
  if (Number.isNaN(wall)) return null;
  return new Date(wall + (wall - easternWallClock(wall))).toISOString();
}
