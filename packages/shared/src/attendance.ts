import type { AttendanceStatus } from "./domain";

/**
 * 출결 상태가 수강권 1회를 차감하는지 (PRD ATT-02).
 * 출석·결석·보강은 차감하고, 사전 취소와 미체크는 차감하지 않는다.
 */
export function isDeducted(status: AttendanceStatus): boolean {
  switch (status) {
    case "present":
    case "absent":
    case "makeup":
      return true;
    case "pre_canceled":
    case "none":
      return false;
  }
}

/**
 * 출결 미체크 회차 (ATT-03, design 3장 '미체크'): scheduled이고 ends_at이 지났고(같은 시각은 아직 아님)
 * attendance = none인 참여 행이 하나라도 있다. 사전 취소는 체크된 것으로 본다.
 */
export function needsAttendanceCheck(
  input: {
    session: { status: "scheduled" | "canceled"; ends_at: string };
    attendees: readonly { attendance: string }[];
  },
  now: Date,
): boolean {
  const { session, attendees } = input;
  if (session.status !== "scheduled") return false;
  if (new Date(session.ends_at).getTime() >= now.getTime()) return false;
  return attendees.some((a) => a.attendance === "none");
}
