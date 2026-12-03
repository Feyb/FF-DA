import { parsePlayerRefs } from "./ai-player-refs.util";

describe("parsePlayerRefs", () => {
  const known = new Set(["4046", "6794"]);

  it("returns a single text segment when there are no refs", () => {
    expect(parsePlayerRefs("Take the best RB available.", known)).toEqual([
      { kind: "text", text: "Take the best RB available." },
    ]);
  });

  it("returns no segments for empty text", () => {
    expect(parsePlayerRefs("", known)).toEqual([]);
  });

  it("marks known and unknown refs", () => {
    expect(
      parsePlayerRefs("Take [[Justin Jefferson|6794]] over [[Ghost Player|9999]].", known),
    ).toEqual([
      { kind: "text", text: "Take " },
      { kind: "player", name: "Justin Jefferson", id: "6794", known: true },
      { kind: "text", text: " over " },
      { kind: "player", name: "Ghost Player", id: "9999", known: false },
      { kind: "text", text: "." },
    ]);
  });

  it("handles multiple adjacent refs", () => {
    const segments = parsePlayerRefs("[[A|4046]][[B|6794]]", known);
    expect(segments.map((s) => s.kind)).toEqual(["player", "player"]);
  });

  it("leaves bare names and malformed refs as text", () => {
    expect(parsePlayerRefs("Justin Jefferson and [[No Id]] stay text", known)).toEqual([
      { kind: "text", text: "Justin Jefferson and [[No Id]] stay text" },
    ]);
  });

  it("holds back an unclosed [[ while streaming", () => {
    expect(parsePlayerRefs("Take [[Justin Jeff", known, true)).toEqual([
      { kind: "text", text: "Take " },
    ]);
    expect(parsePlayerRefs("Take [", known, true)).toEqual([{ kind: "text", text: "Take " }]);
  });

  it("renders the ref once it closes while streaming", () => {
    expect(parsePlayerRefs("Take [[Justin Jefferson|6794]] now", known, true)).toEqual([
      { kind: "text", text: "Take " },
      { kind: "player", name: "Justin Jefferson", id: "6794", known: true },
      { kind: "text", text: " now" },
    ]);
  });

  it("only holds back the trailing unclosed ref, not earlier closed ones", () => {
    const segments = parsePlayerRefs("[[A|4046]] vs [[B|67", known, true);
    expect(segments).toEqual([
      { kind: "player", name: "A", id: "4046", known: true },
      { kind: "text", text: " vs " },
    ]);
  });

  it("emits an unclosed [[ as text once the stream has ended", () => {
    expect(parsePlayerRefs("Take [[Justin Jeff", known)).toEqual([
      { kind: "text", text: "Take [[Justin Jeff" },
    ]);
  });
});
