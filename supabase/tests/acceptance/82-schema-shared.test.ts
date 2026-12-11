// 인수 테스트: 이슈 #82 고정 일정 입력과 파일럿 수강권 발급 — "데이터 변경"(tickets.product_id 검사)과 공유 규칙(packages/shared)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #82 완료 조건 "데이터 변경", 2·4·5·9·14의 바탕, 팀장 결정 2026-12-11 #82 (2)(3)(5),
//   docs/erd.md 3장 "수강권의 product_id는 파일럿 무료 수강권에서만 비어 있다"·"파일럿 수강권 발급", 4장 "고정 일정 입력·수정", 8장 알림,
//   PRD PLT-03, PLT-04, SCH-01, SCH-04, PAY-05
//
// ---------------------------------------------------------------------------
// 기대하는 내보내기 (@vocals/shared). 함수 이름은 문서에 없어 QA가 정했다(#73·#79·#81 shared-rules와 같은 방식).
// 서버 함수(set-fixed-schedule)와 앱(T-09)이 같은 함수를 쓴다(CLAUDE.md 도메인 규칙).
// ---------------------------------------------------------------------------
//   pilotTicketValidUntil(issuedAt: string | Date): string
//     — "YYYY-MM-DD". 발급 시각의 Asia/Seoul 날짜에서 1년 뒤 같은 날짜, 2월 29일이면 2월 28일 (PLT-04)
//   buildSessionStarts(input: {
//       effective_from: string;                                  // "YYYY-MM-DD" (Asia/Seoul)
//       slots: { weekday: number; start_time: string }[];        // weekday 0 = 일요일, start_time "HH:MM" (Asia/Seoul)
//       count: number;
//       now: string | Date;
//     }): (string | Date)[]
//     — 회차 starts_at count개. effective_from부터 날짜 순으로 슬롯 요일의 날 그 시각(Asia/Seoul) 중 now보다 뒤인 것만,
//       이른 순 (SCH-01, erd 4장 "회차 만들기"). 기기 시간대와 상관없다.
//   validateFixedScheduleInput(
//       input: { mode: "issue" | "first" | "change"; effective_from: string;
//                slots: { weekday: number; start_time: string }[]; session_count?: number; duration_min?: number },
//       now: string | Date,
//     ): { ok: true } | { ok: false; fields: ("effective_from" | "slots" | "session_count" | "duration_min")[] }
//     — 틀린 칸 이름 목록(T-09 "칸 아래 안내"에 쓴다, 순서 상관없음). slots: 0개·같은 요일·시각 중복·weekday 0~6 밖·"HH:MM" 아님(초 포함).
//       effective_from: 날짜 형식이 아니거나 오늘(Asia/Seoul)보다 앞. session_count(issue만): 1~100 정수. duration_min(issue만): 10~240 정수.
//       first·change에서는 session_count·duration_min을 보지 않는다 (SCH-01, SCH-04, PLT-03)
//   NOTIFICATION_TYPES에 "schedule_set"·"schedule_changed" (erd 8장, PAY-05, SCH-04)
import * as shared from "@vocals/shared";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { service } from "../helpers/db.ts";
import { attemptWrite } from "../helpers/rls-matrix.ts";
import { EN, PR, ST, createBundle82Db, uuid82 } from "./82-fixture.ts";

const exports_ = shared as unknown as Record<string, unknown>;
function fn<T>(name: string): T {
  const value = exports_[name];
  if (typeof value !== "function")
    throw new Error(`@vocals/shared에 함수 ${name}이(가) 없다 (이슈 #82)`);
  return value as T;
}

type Slot = { weekday: number; start_time: string };
type Mode = "issue" | "first" | "change";
const validUntil = (at: string | Date) =>
  fn<(a: string | Date) => string>("pilotTicketValidUntil")(at);
const starts = (input: {
  effective_from: string;
  slots: Slot[];
  count: number;
  now: string | Date;
}) =>
  fn<(i: typeof input) => (string | Date)[]>("buildSessionStarts")(input).map((x) =>
    new Date(x).toISOString(),
  );
type Validation = { ok: true } | { ok: false; fields: string[] };
const validate = (
  input: {
    mode: Mode;
    effective_from: string;
    slots: Slot[];
    session_count?: number;
    duration_min?: number;
  },
  now: string | Date,
) =>
  fn<(i: typeof input, n: string | Date) => Validation>("validateFixedScheduleInput")(input, now);
const iso = (local: string) => new Date(`${local}+09:00`).toISOString();

// ===========================================================================
// 데이터 변경: tickets.product_id
// ===========================================================================

describe("#82 데이터 변경 tickets.product_id는 파일럿 무료 수강권(결제 없음·0원)에서만 비운다 — PLT-03", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await createBundle82Db();
  });
  afterAll(async () => {
    await db?.close();
  });

  const insertTicket = (o: { product: string | null; payment: string | null; price: number }) =>
    attemptWrite(db, service, {
      sql: `insert into public.tickets
              (enrollment_id, product_id, payment_id, lesson_type, ticket_type, total_sessions, remaining_sessions,
               price_paid, fee_rate, valid_until, status)
            values ($1, $2, $3, 'private', 'regular', 8, 8, $4, null, '2027-12-14', 'active')`,
      params: [EN.A_PILOT, o.product, o.payment, o.price],
      setup: async (tx) => {
        // 결제 행이 필요한 경우(상품 없는 수강권에 결제가 붙음)
        await tx.query(
          `insert into public.payments (id, student_id, product_id, amount, method, pg_transaction_id, status, paid_at)
           values ($1, $2, $3, 320000, 'card', 'qa82-pg-1', 'paid', '2026-12-14 10:00:00+09')`,
          [uuid82(901), ST.A, PR.P_PRIV8],
        );
      },
    });

  it("PLT-03 tickets.product_id는 not null이 아니다(새 마이그레이션)", async () => {
    const { rows } = await db.query<{ is_nullable: string }>(
      `select is_nullable from information_schema.columns
        where table_schema = 'public' and table_name = 'tickets' and column_name = 'product_id'`,
    );
    expect(rows).toEqual([{ is_nullable: "YES" }]);
  });
  it("PLT-03 서버가 상품·결제 없는 0원 수강권(파일럿 무료)을 넣을 수 있다(상품 트레이너 검사에 걸리지 않음)", async () => {
    expect(await insertTicket({ product: null, payment: null, price: 0 })).toBe("allow");
  });
  it("PLT-03 상품 없는데 금액이 0이 아니면 넣을 수 없다", async () => {
    expect(await insertTicket({ product: null, payment: null, price: 1000 })).toBe("reject");
  });
  it("PLT-03 상품 없는데 결제가 있으면 넣을 수 없다", async () => {
    expect(await insertTicket({ product: null, payment: uuid82(901), price: 0 })).toBe("reject");
  });
  it("PLT-03 상품이 있는 수강권은 지금처럼 넣는다(결제 없음·금액 있음 포함)", async () => {
    expect(await insertTicket({ product: PR.P_PRIV8, payment: null, price: 320000 })).toBe("allow");
    expect(await insertTicket({ product: PR.P_PRIV8, payment: uuid82(901), price: 320000 })).toBe(
      "allow",
    );
  });
  it("PLT-03 상품이 있는 수강권은 상품을 비우는 수정도 같은 검사를 받는다(결제 있는 수강권의 상품을 비울 수 없음)", async () => {
    const result = await attemptWrite(db, service, {
      sql: `update public.tickets set product_id = null where id = $1`,
      params: [uuid82(51)],
    });
    expect(result).toBe("reject");
  });
});

// ===========================================================================
// 공유 규칙
// ===========================================================================

describe("#82 pilotTicketValidUntil — 발급일(Asia/Seoul) 1년 뒤 같은 날짜, 2월 29일 → 2월 28일 (PLT-04)", () => {
  it.each([
    ["2026-12-14T06:00:00Z", "2027-12-14"],
    ["2026-12-31T15:30:00Z", "2028-01-01"], // 서울 2027-01-01 00:30
    ["2027-01-01T14:59:00Z", "2028-01-01"], // 서울 2027-01-01 23:59
    ["2028-02-29T01:00:00Z", "2029-02-28"],
    ["2028-02-28T15:10:00Z", "2029-02-28"], // 서울 2028-02-29 00:10
    ["2028-02-28T14:00:00Z", "2029-02-28"], // 서울 2028-02-28 23:00
    ["2027-03-01T00:00:00Z", "2028-03-01"],
  ])("PLT-04 %s → %s", (at, expected) => {
    expect(validUntil(at)).toBe(expected);
    expect(validUntil(new Date(at))).toBe(expected);
  });
});

describe("#82 buildSessionStarts — 시작일 이후 슬롯 중 지금보다 뒤인 것만 이른 순, Asia/Seoul (SCH-01)", () => {
  const NOW = "2026-12-14T06:00:00Z"; // 2026-12-14(월) 15:00 KST
  it("SCH-01 월 10:00(오늘 지남)·목 19:00, 8개 → 12/17부터 번갈아", () => {
    expect(
      starts({
        effective_from: "2026-12-14",
        slots: [
          { weekday: 1, start_time: "10:00" },
          { weekday: 4, start_time: "19:00" },
        ],
        count: 8,
        now: NOW,
      }),
    ).toEqual(
      [
        "2026-12-17T19:00:00",
        "2026-12-21T10:00:00",
        "2026-12-24T19:00:00",
        "2026-12-28T10:00:00",
        "2026-12-31T19:00:00",
        "2027-01-04T10:00:00",
        "2027-01-07T19:00:00",
        "2027-01-11T10:00:00",
      ].map(iso),
    );
  });
  it("SCH-01 슬롯 순서와 상관없이 이른 순(화 08:00을 먼저 줘도 같다), 오늘 지나지 않은 슬롯(월 16:00)은 오늘부터", () => {
    expect(
      starts({
        effective_from: "2026-12-14",
        slots: [
          { weekday: 2, start_time: "08:00" },
          { weekday: 1, start_time: "16:00" },
        ],
        count: 3,
        now: NOW,
      }),
    ).toEqual(["2026-12-14T16:00:00", "2026-12-15T08:00:00", "2026-12-21T16:00:00"].map(iso));
  });
  it("SCH-01 같은 요일 두 시각, 시작일이 미래(12/20 일요일)", () => {
    expect(
      starts({
        effective_from: "2026-12-20",
        slots: [
          { weekday: 0, start_time: "20:00" },
          { weekday: 0, start_time: "09:30" },
        ],
        count: 3,
        now: NOW,
      }),
    ).toEqual(["2026-12-20T09:30:00", "2026-12-20T20:00:00", "2026-12-27T09:30:00"].map(iso));
  });
  it("SCH-01 새벽 슬롯은 서울 날짜의 요일(일 00:30은 UTC로 토요일)", () => {
    expect(
      starts({
        effective_from: "2026-12-14",
        slots: [{ weekday: 0, start_time: "00:30" }],
        count: 2,
        now: NOW,
      }),
    ).toEqual(["2026-12-20T00:30:00", "2026-12-27T00:30:00"].map(iso));
  });
  it("SCH-01 now와 같은 시각은 '지금보다 뒤'가 아니다", () => {
    expect(
      starts({
        effective_from: "2026-12-14",
        slots: [{ weekday: 1, start_time: "15:00" }],
        count: 1,
        now: NOW,
      }),
    ).toEqual(["2026-12-21T15:00:00"].map(iso));
  });
  it("SCH-01 기기 시간대가 달라도 같다(TZ 환경 변수와 상관없음: 결과는 Asia/Seoul 기준 고정)", () => {
    const a = starts({
      effective_from: "2027-03-01",
      slots: [{ weekday: 1, start_time: "23:30" }],
      count: 2,
      now: NOW,
    });
    expect(a).toEqual(["2027-03-01T23:30:00", "2027-03-08T23:30:00"].map(iso));
  });
});

describe("#82 validateFixedScheduleInput — T-09 입력 검사 (SCH-01, SCH-04, PLT-03)", () => {
  const NOW = "2026-12-14T06:00:00Z";
  const base = {
    mode: "issue" as Mode,
    effective_from: "2026-12-14",
    slots: [{ weekday: 4, start_time: "19:00" }],
    session_count: 8,
    duration_min: 50,
  };
  const fieldsOf = (r: Validation) => (r.ok ? [] : [...r.fields].sort());
  it("SCH-01 올바른 입력과 경계값(횟수 1·100, 길이 10·240, 시작일 오늘)은 ok", () => {
    expect(validate(base, NOW)).toEqual({ ok: true });
    expect(validate({ ...base, session_count: 1, duration_min: 10 }, NOW)).toEqual({ ok: true });
    expect(validate({ ...base, session_count: 100, duration_min: 240 }, NOW)).toEqual({
      ok: true,
    });
  });
  it.each([
    ["슬롯 0개", { slots: [] }, ["slots"]],
    [
      "같은 요일·시각 중복",
      {
        slots: [
          { weekday: 4, start_time: "19:00" },
          { weekday: 4, start_time: "19:00" },
        ],
      },
      ["slots"],
    ],
    ["시각에 초", { slots: [{ weekday: 4, start_time: "19:00:30" }] }, ["slots"]],
    ["시각 형식이 아님", { slots: [{ weekday: 4, start_time: "저녁" }] }, ["slots"]],
    ["요일 7", { slots: [{ weekday: 7, start_time: "19:00" }] }, ["slots"]],
    ["시작일이 어제", { effective_from: "2026-12-13" }, ["effective_from"]],
    ["시작일 형식이 아님", { effective_from: "" }, ["effective_from"]],
    ["횟수 0", { session_count: 0 }, ["session_count"]],
    ["횟수 101", { session_count: 101 }, ["session_count"]],
    ["횟수 2.5", { session_count: 2.5 }, ["session_count"]],
    ["길이 9", { duration_min: 9 }, ["duration_min"]],
    ["길이 241", { duration_min: 241 }, ["duration_min"]],
    [
      "여러 칸이 함께 틀림",
      { slots: [], session_count: 0, duration_min: 300 },
      ["duration_min", "session_count", "slots"],
    ],
  ])("SCH-01 %s → 그 칸", (_name, patch, fields) => {
    expect(fieldsOf(validate({ ...base, ...patch }, NOW))).toEqual(fields);
  });
  it("SCH-01 오늘 판정은 Asia/Seoul: 2027-01-01 00:30 KST에 2026-12-31은 틀리고 2027-01-01은 맞다", () => {
    const now = "2026-12-31T15:30:00Z";
    expect(fieldsOf(validate({ ...base, effective_from: "2026-12-31" }, now))).toEqual([
      "effective_from",
    ]);
    expect(validate({ ...base, effective_from: "2027-01-01" }, now)).toEqual({ ok: true });
  });
  it.each(["first", "change"] as const)(
    "SCH-04 %s에서는 횟수·길이를 보지 않는다(없어도 ok), 슬롯·날짜는 본다",
    (mode) => {
      const input = { mode, effective_from: "2026-12-14", slots: base.slots };
      expect(validate(input, NOW)).toEqual({ ok: true });
      expect(
        fieldsOf(validate({ ...input, effective_from: "2026-12-13", slots: [] }, NOW)),
      ).toEqual(["effective_from", "slots"]);
    },
  );
});

describe("#82 알림 type schedule_set·schedule_changed (erd 8장, PAY-05, SCH-04)", () => {
  it("PAY-05 SCH-04 NOTIFICATION_TYPES에 schedule_set·schedule_changed가 있고 기존 값은 그대로", () => {
    const types = (shared as unknown as { NOTIFICATION_TYPES?: readonly string[] })
      .NOTIFICATION_TYPES;
    expect(types).toEqual(
      expect.arrayContaining([
        "feedback_added",
        "ticket_one_left",
        "schedule_set",
        "schedule_changed",
      ]),
    );
  });
});
