import { describe, expect, it } from "vitest";
import {
  compareEndedTickets,
  fixedScheduleAt,
  groupStudentTickets,
  latestEndedTicketPerTrainer,
  sortFixedSlots,
  ticketHistoryStatus,
} from "./ticket.ts";

const t = (
  id: string,
  status: "active" | "waiting_schedule" | "ended",
  validUntil: string,
  createdAt: string,
) => ({ id, status, valid_until: validUntil, created_at: createdAt });

describe("groupStudentTickets (PAY-03, PAY-05, 결정 T2)", () => {
  it("PAY-03 PAY-05 듣고 있는 수강권은 진행 중 → 일정 대기, 같은 상태 안에서는 유효기간 이른 순", () => {
    const { current } = groupStudentTickets([
      t("w1", "waiting_schedule", "2027-01-01", "2026-01-01T00:00:00Z"),
      t("a2", "active", "2027-09-15", "2026-09-15T00:00:00Z"),
      t("a1", "active", "2027-03-01", "2026-03-01T00:00:00Z"),
    ]);
    expect(current.map((x) => x.id)).toEqual(["a1", "a2", "w1"]);
  });

  it("PAY-03 끝난 수강권도 남고, 최근에 끝난 순(발급이 늦은 순)이다", () => {
    const { current, ended } = groupStudentTickets([
      t("old", "ended", "2026-10-01", "2025-10-01T01:00:00Z"),
      t("new", "ended", "2027-08-01", "2026-08-01T01:00:00Z"),
      t("a", "active", "2027-09-15", "2026-09-15T00:00:00Z"),
    ]);
    expect(current.map((x) => x.id)).toEqual(["a"]);
    expect(ended.map((x) => x.id)).toEqual(["new", "old"]);
  });

  it("PAY-03 발급 시각이 같으면 id 순으로 늘 같은 차례다", () => {
    const at = "2026-08-01T01:00:00Z";
    expect(compareEndedTickets({ id: "a", created_at: at }, { id: "b", created_at: at })).toBe(-1);
  });
});

describe("latestEndedTicketPerTrainer (PAY-07, #63·#180)", () => {
  it("PAY-07 트레이너마다 가장 최근에 끝난 수강권 하나, 트레이너는 처음 나온 순", () => {
    const rows = [
      { id: "h-old", trainer_id: "H", created_at: "2026-03-01T01:00:00Z" },
      { id: "y", trainer_id: "Y", created_at: "2025-10-01T01:00:00Z" },
      { id: "h-new", trainer_id: "H", created_at: "2026-08-01T01:00:00Z" },
    ];
    expect(latestEndedTicketPerTrainer(rows).map((x) => x.id)).toEqual(["h-new", "y"]);
  });
});

describe("fixedScheduleAt (SCH-01, SCH-04)", () => {
  const cur = { effective_from: "2026-09-22", effective_to: "2026-11-30", slots: ["화"] };
  const next = { effective_from: "2026-12-01", effective_to: null, slots: ["목"] };

  it("SCH-01 SCH-04 오늘 걸린 일정과 적용일이 뒤인 예정된 변경을 나눈다", () => {
    expect(fixedScheduleAt([next, cur], "2026-11-23")).toEqual({ current: cur, upcoming: next });
  });

  it("SCH-04 effective_to 당일까지는 기존 일정, 적용일부터는 새 일정이 지금이다", () => {
    expect(fixedScheduleAt([cur, next], "2026-11-30").current).toBe(cur);
    expect(fixedScheduleAt([cur, next], "2026-12-01")).toEqual({ current: next, upcoming: null });
  });

  it("SCH-01 고정 일정이 없으면(일정 대기) 둘 다 없다", () => {
    expect(fixedScheduleAt([], "2026-11-23")).toEqual({ current: null, upcoming: null });
  });

  it("SCH-01 요일·시각은 요일 순(0 = 일요일), 같은 요일은 시각 순", () => {
    expect(
      sortFixedSlots([
        { weekday: 4, start_time: "20:00:00" },
        { weekday: 2, start_time: "19:00:00" },
        { weekday: 2, start_time: "09:30:00" },
      ]),
    ).toEqual([
      { weekday: 2, start_time: "09:30:00" },
      { weekday: 2, start_time: "19:00:00" },
      { weekday: 4, start_time: "20:00:00" },
    ]);
  });
});

describe("ticketHistoryStatus (ATT-05, #180 수강권 출결 내역)", () => {
  const ends = "2026-11-24T19:50:00+09:00";
  const before = new Date("2026-11-23T12:00:00+09:00");
  const after = new Date("2026-11-25T12:00:00+09:00");
  const scheduled = { status: "scheduled", ends_at: ends } as const;

  it("ATT-05 끝나지 않은 미체크 회차는 배지 없음 대신 '예정'(upcoming)", () => {
    expect(
      ticketHistoryStatus({ session: scheduled, attendee: { attendance: "none" } }, before),
    ).toBe("upcoming");
  });

  it("ATT-05 끝난 미체크 회차는 '출결 전'(unchecked)", () => {
    expect(
      ticketHistoryStatus({ session: scheduled, attendee: { attendance: "none" } }, after),
    ).toBe("unchecked");
  });

  it("ATT-05 출결이 있으면 그 출결, 트레이너가 취소한 회차는 취소됨", () => {
    expect(
      ticketHistoryStatus({ session: scheduled, attendee: { attendance: "makeup" } }, after),
    ).toBe("makeup");
    expect(
      ticketHistoryStatus(
        {
          session: { status: "canceled", ends_at: ends },
          attendee: { attendance: "pre_canceled", canceled_by: "trainer" },
        },
        before,
      ),
    ).toBe("canceled");
  });
});
