import type { StudentSessionStatus } from "./schedule.ts";
import { studentSessionStatus } from "./schedule.ts";
import type { AttendanceStatus, CanceledBy, LessonSessionStatus, TicketStatus } from "./domain.ts";

/**
 * 학생 수강권 목록(S-06, #180)의 묶음과 정렬 (PAY-03, PAY-05, 팀장 결정 T2).
 * - 듣고 있는 수강권: 진행 중(active) → 일정 대기(waiting_schedule), 같은 상태 안에서는 유효기간(valid_until) 이른 순.
 * - 끝난 수강권(ended)도 목록에 남는다(ATT-05). "최근에 끝난 순"은 발급(created_at)이 늦은 순으로 본다:
 *   erd에 종료 시각 컬럼이 없고, 같은 학생의 수강권은 먼저 발급한 것이 먼저 끝나기 때문이다
 *   (유효기간도 발급일 + 1년이라 같은 순서가 된다). 같으면 id 순.
 */
export interface SortableTicket {
  id: string;
  status: TicketStatus;
  valid_until: string;
  created_at: string;
}

const STATUS_ORDER: Record<TicketStatus, number> = { active: 0, waiting_schedule: 1, ended: 2 };

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** 끝난 수강권 비교: 최근에 끝난 것(발급이 늦은 것)이 앞 (PAY-03, 결정 T2) */
export function compareEndedTickets(
  a: Pick<SortableTicket, "id" | "created_at">,
  b: Pick<SortableTicket, "id" | "created_at">,
): number {
  const diff = new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  return diff !== 0 ? diff : byId(a, b);
}

/** S-06 묶음 둘: 듣고 있는 수강권(진행 중 → 일정 대기, 유효기간 이른 순)과 끝난 수강권(최근에 끝난 순) (PAY-03, PAY-05) */
export function groupStudentTickets<T extends SortableTicket>(
  tickets: readonly T[],
): { current: T[]; ended: T[] } {
  const current = tickets
    .filter((t) => t.status !== "ended")
    .sort(
      (a, b) =>
        STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
        a.valid_until.localeCompare(b.valid_until) ||
        byId(a, b),
    );
  const ended = tickets.filter((t) => t.status === "ended").sort(compareEndedTickets);
  return { current, ended };
}

/** 트레이너마다 가장 최근에 끝난 수강권 하나(S-04 수강권 모두 끝남 카드, #63·#180, PAY-07). 트레이너 순서는 처음 나온 순 */
export function latestEndedTicketPerTrainer<
  T extends Pick<SortableTicket, "id" | "created_at"> & { trainer_id: string },
>(tickets: readonly T[]): T[] {
  const latest = new Map<string, T>();
  for (const t of tickets) {
    const prev = latest.get(t.trainer_id);
    if (!prev || compareEndedTickets(t, prev) < 0) latest.set(t.trainer_id, t);
  }
  return [...latest.values()];
}

/** 고정 일정 한 벌(effective_from·effective_to는 Asia/Seoul 날짜 "YYYY-MM-DD") */
export interface DatedFixedSchedule {
  effective_from: string;
  effective_to: string | null;
}

/**
 * 수강권의 고정 일정 중 오늘(Asia/Seoul 날짜) 걸린 것과 예정된 변경 (SCH-01, SCH-04, erd 4장 effective_from·effective_to).
 * - 지금: effective_from ≤ 오늘이고 effective_to가 비었거나 오늘 이후인 것(여럿이면 effective_from이 늦은 것).
 * - 예정된 변경: effective_from이 오늘 뒤인 것 중 가장 이른 것.
 */
export function fixedScheduleAt<F extends DatedFixedSchedule>(
  schedules: readonly F[],
  today: string,
): { current: F | null; upcoming: F | null } {
  const current =
    [...schedules]
      .filter(
        (s) => s.effective_from <= today && (s.effective_to === null || s.effective_to >= today),
      )
      .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0] ?? null;
  const upcoming =
    [...schedules]
      .filter((s) => s.effective_from > today)
      .sort((a, b) => a.effective_from.localeCompare(b.effective_from))[0] ?? null;
  return { current, upcoming };
}

/** 고정 일정 요일·시각 정렬: 요일(0 = 일요일) 순, 같은 요일은 시각 순 (SCH-01) */
export function sortFixedSlots<S extends { weekday: number; start_time: string }>(
  slots: readonly S[],
): S[] {
  return [...slots].sort(
    (a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time),
  );
}

/** 수강권 출결 내역 줄 배지(design 3장 '수강권 출결 내역 (#180)'). upcoming = "예정" */
export type TicketHistoryStatus = StudentSessionStatus | "upcoming";

/**
 * S-07 출결 내역 한 줄(내 참여 행)의 배지 하나 (ATT-05, #180).
 * 학생 일정 규칙(studentSessionStatus)과 같은 순서로 고르되, 끝나지 않은 none(시작 전·진행 중)은
 * 배지 없음 대신 "예정"(upcoming)이다.
 */
export function ticketHistoryStatus(
  input: {
    session: { status: LessonSessionStatus; ends_at: string | Date };
    attendee: { attendance: AttendanceStatus; canceled_by?: CanceledBy | null };
  },
  now: Date,
): TicketHistoryStatus {
  return studentSessionStatus(input, now) ?? "upcoming";
}
