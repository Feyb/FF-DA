import {
  CALC_MAX_ASSETS,
  calcQueryFor,
  decodeCalcSelection,
  encodeCalcSelection,
} from "./trade-calc-query.util";

describe("calculator query", () => {
  it("round-trips", () => {
    const sel = { partnerRosterId: 4, give: ["123", "pick:2027:1:4"], get: ["456"] };
    expect(decodeCalcSelection(encodeCalcSelection(sel))).toEqual(sel);
  });

  it("handles empty sides", () => {
    expect(decodeCalcSelection("3~~")).toEqual({ partnerRosterId: 3, give: [], get: [] });
  });

  it("REQ-BS-13: puts a player on the side of his team, without a partner for my own", () => {
    expect(calcQueryFor("42", 5, 1)).toEqual({ calc: "5~~42" });
    expect(calcQueryFor("42", 1, 1)).toEqual({ calc: "~42~" });
    expect(decodeCalcSelection("~42~")).toEqual({ partnerRosterId: null, give: ["42"], get: [] });
  });

  it("rejects malformed input", () => {
    expect(decodeCalcSelection(null)).toBeNull();
    expect(decodeCalcSelection("")).toBeNull();
    expect(decodeCalcSelection("abc~1~2")).toBeNull();
    expect(decodeCalcSelection("0~1~2")).toBeNull();
    expect(decodeCalcSelection("1~2")).toBeNull();
  });

  it("drops invalid ids, dedupes and caps each side", () => {
    const many = Array.from({ length: 9 }, (_, i) => `${i + 1}`).join(",");
    const sel = decodeCalcSelection(`2~1,1,<x>,${many}~1,99`);
    expect(sel?.give.length).toBe(CALC_MAX_ASSETS);
    expect(sel?.give[0]).toBe("1");
    expect(sel?.give).not.toContain("<x>");
    // an id cannot be on both sides
    expect(sel?.get).toEqual(["99"]);
  });
});
