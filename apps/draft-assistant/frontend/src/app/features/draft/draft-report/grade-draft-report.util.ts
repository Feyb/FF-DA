/** Grades of a whole draft, shared by the Draft report and the mock draft (REQ-DG-17). */
import { StrengthPlayer, TeamRoster } from "../utils/roster-strength.util";
import { gradeDraft, TeamDraftGrade } from "./draft-grade.util";
import {
  buildDraftGradeInput,
  DraftReportSourceData,
  ReportPlayerSource,
} from "./draft-report-input.util";
import { gradeRookieDraft, RookieTeamGrade } from "./rookie-grade.util";

export interface DraftReportData extends DraftReportSourceData {
  rows: readonly (ReportPlayerSource & { age: number | null })[];
  /** Rosters the rookies join; [] = unknown. Only used for rookie drafts. */
  leagueRosters: readonly TeamRoster[];
}

export type DraftReportGrades =
  | { kind: "lineup"; teams: TeamDraftGrade[] }
  | { kind: "rookie"; teams: RookieTeamGrade[] };

/** Rookie drafts are graded by value and need fit, all others by lineup and value. */
export function gradeDraftReport(data: DraftReportData): DraftReportGrades {
  const input = buildDraftGradeInput(data);
  if (!data.rookiePool) return { kind: "lineup", teams: gradeDraft(input) };
  const strengthPlayers = new Map<string, StrengthPlayer>(
    data.rows.map((row) => [
      row.playerId,
      {
        playerId: row.playerId,
        position: row.position,
        value: data.valueByPlayer.get(row.playerId) ?? null,
        age: row.age,
      },
    ]),
  );
  return {
    kind: "rookie",
    teams: gradeRookieDraft({
      ...input,
      rosters: data.leagueRosters,
      strengthPlayers,
      applyAgeDiscount: true,
    }),
  };
}
