/** Empty when Sleeper knows no name. */
export function fullNameOf(
  player: { full_name?: string | null; first_name?: string | null; last_name?: string | null } = {},
): string {
  return player.full_name?.trim() || `${player.first_name ?? ""} ${player.last_name ?? ""}`.trim();
}

export function extractLastName(fullName: string): string | null {
  const trimmed = fullName.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(/\s+/);
  return parts.length > 1 ? parts[parts.length - 1] : trimmed;
}
