/** Each side of the calculator. */
export const CALC_MAX_ASSETS = 6;
export const CALC_QUERY_PARAM = "calc";

export interface CalcSelection {
  /** Null leaves the choice to the calculator. */
  partnerRosterId: number | null;
  give: string[];
  get: string[];
}

const ID_PATTERN = /^[A-Za-z0-9:_-]+$/;

export function encodeCalcSelection(sel: CalcSelection): string {
  return `${sel.partnerRosterId ?? ""}~${sel.give.join(",")}~${sel.get.join(",")}`;
}

/** Query parameters that open the calculator with this player on the side of his team. */
export function calcQueryFor(playerId: string, rosterId: number, userRosterId: number) {
  const selection: CalcSelection =
    rosterId === userRosterId
      ? { partnerRosterId: null, give: [playerId], get: [] }
      : { partnerRosterId: rosterId, give: [], get: [playerId] };
  return { [CALC_QUERY_PARAM]: encodeCalcSelection(selection) };
}

export function decodeCalcSelection(raw: string | null | undefined): CalcSelection | null {
  if (!raw) return null;
  const parts = raw.split("~");
  if (parts.length !== 3) return null;
  const partnerRosterId = parts[0] === "" ? null : Number(parts[0]);
  if (partnerRosterId !== null && !(Number.isInteger(partnerRosterId) && partnerRosterId > 0))
    return null;
  const ids = (s: string): string[] =>
    [...new Set(s.split(",").filter((id) => ID_PATTERN.test(id)))].slice(0, CALC_MAX_ASSETS);
  const give = ids(parts[1]);
  const get = ids(parts[2]).filter((id) => !give.includes(id));
  return { partnerRosterId, give, get };
}
