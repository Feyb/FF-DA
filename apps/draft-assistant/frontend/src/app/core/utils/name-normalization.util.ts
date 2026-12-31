const NAME_SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "v"]);

/**
 * Comparable form of a player name: lower case, no punctuation, no generational
 * suffix ("Kenneth Walker III" and "Kenneth Walker" are the same player).
 */
export function normalizeName(name: string): string {
  const words = name
    .toLowerCase()
    .replace(/[.'’]/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  while (words.length > 2 && NAME_SUFFIXES.has(words[words.length - 1])) words.pop();
  return words.join("");
}
