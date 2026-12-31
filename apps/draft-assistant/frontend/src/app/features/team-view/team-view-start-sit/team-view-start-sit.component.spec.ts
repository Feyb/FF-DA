import { TestBed } from "@angular/core/testing";
import { StartSitCandidate, buildStartSitPlan } from "../../../core/utils/start-sit.util";
import { TeamViewStartSitComponent } from "./team-view-start-sit.component";

describe("TeamViewStartSitComponent", () => {
  const player = (
    playerId: string,
    position: string,
    rawScore: number,
    kickoff: number,
  ): StartSitCandidate => ({
    playerId,
    fullName: `P ${playerId}`,
    position,
    team: "KC",
    injuryStatus: null,
    onBye: false,
    rawScore,
    kickoff,
  });
  const SUN = Date.UTC(2027, 0, 3, 18);
  const MON = Date.UTC(2027, 0, 5, 1, 15);

  const render = (candidates: StartSitCandidate[]): HTMLElement => {
    const fixture = TestBed.createComponent(TeamViewStartSitComponent);
    fixture.componentRef.setInput(
      "plan",
      buildStartSitPlan(["WR", "FLEX"], ["late", "early"], candidates, { now: SUN - 1 }),
    );
    fixture.componentRef.setInput("source", "projections");
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it("shows no change when the same players start", () => {
    const el = render([player("late", "WR", 9, MON), player("early", "WR", 12, SUN)]);
    expect(el.querySelectorAll(".slot-changed").length).toBe(0);
    expect(el.textContent).toContain("Your lineup is already optimal");
  });

  it("explains a new order", () => {
    const el = render([
      player("late", "WR", 9, MON),
      player("early", "WR", 12, SUN),
      player("bench", "RB", 6, MON),
    ]);
    expect(el.querySelectorAll(".slot-changed").length).toBe(2);
    expect(el.querySelector(".order-change")?.textContent).toContain("Move P late to FLEX");
    expect(el.textContent).toContain("P bench (RB, 6.0 pts) can still step in");
    expect(el.textContent).not.toContain("already optimal");
  });
});
