// 인수 테스트: 이슈 #82 고정 일정 입력과 파일럿 수강권 발급 — 완료 조건 1~15(서버 함수 set-fixed-schedule)
// (QA가 개발 전에 쓴다. 개발은 고치지 않는다. 틀렸다고 보면 `[질문] 받는 역할: QA`)
//
// 근거: 이슈 #82 완료 조건 1~15, 팀장 결정 2026-12-11 #82 (1)~(5), docs/erd.md 3장 "파일럿 수강권 발급"·4장 "고정 일정 입력·수정"·8장,
//   PRD PLT-03, PLT-04, PLT-05, STL-06, SCH-01, SCH-03, SCH-04, PAY-05, ATT-02
//
// 계약(함수 이름·입력·결과·오류 코드)은 82-fixture.ts 머리말에 있다. 요약:
//   import { setFixedSchedule } from "supabase/functions/set-fixed-schedule/core.ts"
//   setFixedSchedule({ db }, { callerId, body, now })
//     body: { mode: "issue", enrollment_id, session_count, duration_min, effective_from, slots }
//         | { mode: "first" | "change", ticket_id, effective_from, slots }
//     → { ok: true, ticket_id } | { ok: false, error: "unauthenticated" | "not_trainer" | "not_found" | "not_pilot"
//                                                 | "already_issued" | "invalid_request" | "exceeds_valid_until" }
//
// 판정 방법(#81과 같다)
//   - 테스트마다 바깥 트랜잭션 하나를 열고(끝나면 되돌린다) 서버 함수에는 service_role 연결을 savepoint 트랜잭션으로 준다.
//   - 실패하면 판정 표 전체(82-fixture.ts ALL_TABLES)가 부르기 전과 같아야 한다.
//   - 주요 성공 경로는 PGlite 그대로와 "postgres.js 직렬화 흉내"(79-fixture.ts postgresJsRunner, jsonb 이중 인코딩 함정) 두 가지로 돌린다.
//   - "동시에 두 번"은 PGlite가 연결 하나라 실제 병렬은 만들 수 없다. 커밋하는 연결로 두 호출을 함께 보내 한 벌만 생기는지 본다.
//     실제 Postgres 두 연결에서의 동작은 판정 때 Postgres 임시 클러스터에서 따로 확인한다.
//   - 시각은 now로 넘긴다(기본 NOW = 2026-12-14(월) 15:00 KST). 요일·시각은 Asia/Seoul 기준이다.
//   - 개발 전에는 core.ts가 없어 서버 함수 테스트가 모두 실패한다. 정상이다. 준비 상태 확인은 개발 전에도 통과한다.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { service } from "../helpers/db.ts";
import { attempt } from "../helpers/rls-matrix.ts";
import {
  ACT_DELETABLE_FROM_TODAY,
  ACT_KEPT,
  EN,
  FS,
  LS,
  NOW,
  SEED,
  ST,
  TK,
  TODAY,
  TODAY_PLUS_1Y,
  TR,
  committingDb,
  createBundle82Db,
  loadSetFixedSchedule,
  postgresJsRunner,
  savepointDb,
  snapshot,
  uuid82,
} from "./82-fixture.ts";
import type { ScheduleResult } from "./82-fixture.ts";

let db: PGlite;

beforeAll(async () => {
  db = await createBundle82Db();
});
afterAll(async () => {
  await db?.close();
});

type Driver = "pglite" | "postgres.js";
type Ctx = {
  tx: Transaction;
  call: (callerId: string | null, body: unknown, now?: Date) => Promise<ScheduleResult>;
  rows: <R>(sql: string, params?: unknown[]) => Promise<R[]>;
};

/** 바깥 트랜잭션 안에서 service_role로 fn. 끝나면 항상 되돌린다 */
async function inWorld<T>(fn: (ctx: Ctx) => Promise<T>, driver: Driver = "pglite"): Promise<T> {
  const setFixedSchedule = await loadSetFixedSchedule();
  let result: T | undefined;
  let failure: unknown;
  let failed = false;
  await db.transaction(async (tx) => {
    try {
      await tx.exec("set local role service_role");
      const scheduleDb = savepointDb(
        tx,
        driver === "postgres.js" ? postgresJsRunner(tx) : undefined,
      );
      const ctx: Ctx = {
        tx,
        call: (callerId, body, now = NOW) =>
          setFixedSchedule({ db: scheduleDb }, { callerId, body, now }),
        rows: async <R>(sql: string, params: unknown[] = []) =>
          (await tx.query<R>(sql, params)).rows,
      };
      result = await fn(ctx);
    } catch (error) {
      failed = true;
      failure = error;
    }
    await tx.rollback();
  });
  if (failed) throw failure;
  return result as T;
}

/** 실패해야 하는 호출: 실패 코드와 "아무것도 바뀌지 않음" */
async function expectRejected(
  ctx: Ctx,
  callerId: string | null,
  body: unknown,
  codes: string[],
  now: Date = NOW,
): Promise<ScheduleResult> {
  const before = await snapshot(ctx.tx);
  const result = await ctx.call(callerId, body, now);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(codes).toContain(result.error);
  expect(await snapshot(ctx.tx)).toEqual(before);
  return result;
}

function okTicket(result: ScheduleResult): string {
  if (!result.ok) throw new Error(`성공해야 하는데 실패했다: ${JSON.stringify(result)}`);
  expect(typeof result.ticket_id).toBe("string");
  return result.ticket_id;
}

type Slot = { weekday: number; start_time: string };
const issue = (o: Partial<Record<string, unknown>> = {}) => ({
  mode: "issue",
  enrollment_id: EN.A_PILOT,
  session_count: 8,
  duration_min: 50,
  effective_from: TODAY,
  slots: [
    { weekday: 1, start_time: "10:00" },
    { weekday: 4, start_time: "19:00" },
  ] as Slot[],
  ...o,
});
const first = (ticketId: string, o: Partial<Record<string, unknown>> = {}) => ({
  mode: "first",
  ticket_id: ticketId,
  effective_from: "2026-12-16",
  slots: [
    { weekday: 3, start_time: "18:00" },
    { weekday: 6, start_time: "11:00" },
  ] as Slot[],
  ...o,
});
const change = (ticketId: string, o: Partial<Record<string, unknown>> = {}) => ({
  mode: "change",
  ticket_id: ticketId,
  effective_from: TODAY,
  slots: [{ weekday: 4, start_time: "20:00" }] as Slot[],
  ...o,
});

// ---------------------------------------------------------------------------
// 읽기 도우미
// ---------------------------------------------------------------------------

type TicketRow = {
  id: string;
  enrollment_id: string;
  product_id: string | null;
  payment_id: string | null;
  group_class_id: string | null;
  lesson_type: string;
  ticket_type: string;
  total_sessions: number;
  remaining_sessions: number;
  price_paid: number;
  fee_rate: string | null;
  valid_until: string;
  status: string;
  end_reason: string | null;
};
const ticketsOf = (ctx: Ctx, enrollmentId: string) =>
  ctx.rows<TicketRow>(
    `select id, enrollment_id, product_id, payment_id, group_class_id, lesson_type::text, ticket_type::text,
            total_sessions, remaining_sessions, price_paid, fee_rate::text, valid_until::text, status::text, end_reason::text
       from public.tickets where enrollment_id = $1 order by created_at, id`,
    [enrollmentId],
  );
const ticketRow = async (ctx: Ctx, ticketId: string) =>
  (
    await ctx.rows<TicketRow>(
      `select id, enrollment_id, product_id, payment_id, group_class_id, lesson_type::text, ticket_type::text,
              total_sessions, remaining_sessions, price_paid, fee_rate::text, valid_until::text, status::text, end_reason::text
         from public.tickets where id = $1`,
      [ticketId],
    )
  )[0];

type ScheduleRow = { id: string; effective_from: string; effective_to: string | null };
const schedulesOf = (ctx: Ctx, ticketId: string) =>
  ctx.rows<ScheduleRow>(
    `select id, effective_from::text, effective_to::text, group_class_id
       from public.fixed_schedules where ticket_id = $1 order by effective_from, created_at, id`,
    [ticketId],
  );
const slotsOf = (ctx: Ctx, scheduleId: string) =>
  ctx.rows<{ weekday: number; start_time: string }>(
    `select weekday, to_char(start_time, 'HH24:MI') as start_time
       from public.fixed_schedule_slots where fixed_schedule_id = $1 order by weekday, start_time`,
    [scheduleId],
  );

type SessionRow = {
  id: string;
  trainer_id: string;
  group_class_id: string | null;
  fixed_schedule_id: string | null;
  kind: string;
  mode: string;
  status: string;
  starts_at: string;
  minutes: number;
  attendance: string;
  canceled_by: string | null;
  deducted: boolean;
  session_amount: number | null;
  checked_at: string | null;
  student_id: string;
};
/** 그 수강권의 회차(참여 행 기준), 시작 순 */
const sessionsOf = (ctx: Ctx, ticketId: string) =>
  ctx.rows<SessionRow>(
    `select s.id, s.trainer_id, s.group_class_id, s.fixed_schedule_id, s.kind::text, s.mode::text, s.status::text,
            to_char(s.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as starts_at,
            (extract(epoch from (s.ends_at - s.starts_at)) / 60)::int as minutes,
            a.attendance::text, a.canceled_by::text, a.deducted, a.session_amount, a.checked_at::text, a.student_id
       from public.session_attendees a join public.lesson_sessions s on s.id = a.session_id
      where a.ticket_id = $1 order by s.starts_at, s.id`,
    [ticketId],
  );
/** 회차와 참여 행을 id로 그대로 읽는다(바뀌지 않았는지 비교) */
const rawSessions = (ctx: Ctx, ids: readonly string[]) =>
  ctx.rows<Record<string, unknown>>(
    `select row_to_json(s)::text as s,
            (select coalesce(json_agg(row_to_json(a) order by a.id), '[]')::text from public.session_attendees a where a.session_id = s.id) as a
       from public.lesson_sessions s where s.id = any($1::uuid[]) order by s.id`,
    [ids],
  );
const notificationsOf = (ctx: Ctx, userId: string) =>
  ctx.rows<{ type: string; payload: unknown; read_at: string | null }>(
    `select type, payload, read_at::text from public.notifications where user_id = $1 order by created_at, id`,
    [userId],
  );

/** 새로 생긴 회차가 기대 시각·길이·모양인지 */
function expectNewSessions(
  rows: SessionRow[],
  o: { starts: string[]; minutes: number; trainer: string; schedule: string; student: string },
) {
  expect(rows.map((r) => r.starts_at)).toEqual(o.starts.map((s) => new Date(s).toISOString()));
  for (const r of rows) {
    expect(r).toMatchObject({
      trainer_id: o.trainer,
      group_class_id: null,
      fixed_schedule_id: o.schedule,
      kind: "regular",
      mode: "offline",
      status: "scheduled",
      minutes: o.minutes,
      attendance: "none",
      canceled_by: null,
      deducted: false,
      session_amount: null,
      checked_at: null,
      student_id: o.student,
    });
  }
}

// ===========================================================================
// 준비 상태 확인 (개발 전에도 통과)
// ===========================================================================

describe("#82 준비 상태 확인(서버로 보면 판정 대상이 있다)", () => {
  const exists = (sql: string, params: unknown[]) =>
    attempt(db, service, "select", { sql, params });
  it.each([
    [
      "ST.A ↔ PILOT: pilot_free 수강 관계, 수강권 없음, 학생 active, 트레이너 approved·is_pilot",
      `select 1 from public.enrollments e join public.users s on s.id = e.student_id
          join public.trainer_profiles tp on tp.user_id = e.trainer_id
        where e.id = $1 and e.pilot_free and s.status = 'active' and tp.approval_status = 'approved' and tp.is_pilot
          and not exists (select 1 from public.tickets t where t.enrollment_id = e.id)`,
      [EN.A_PILOT],
    ],
    [
      "ST.A ↔ UNPILOT: pilot_free 수강 관계(수강권 없음), 트레이너 is_pilot false",
      `select 1 from public.enrollments e join public.trainer_profiles tp on tp.user_id = e.trainer_id
        where e.id = $1 and e.pilot_free and not tp.is_pilot
          and not exists (select 1 from public.tickets t where t.enrollment_id = e.id)`,
      [EN.A_UNPILOT],
    ],
    [
      "TK.WAIT: 1:1 정기 waiting_schedule, 상품 60분, 남은 4",
      `select 1 from public.tickets t join public.lesson_products p on p.id = t.product_id
        where t.id = $1 and t.status = 'waiting_schedule' and t.lesson_type = 'private' and t.ticket_type = 'regular'
          and t.remaining_sessions = 4 and p.duration_min = 60`,
      [TK.WAIT],
    ],
    [
      "TK.ACT: active, 남은 7, 고정 일정 하나(effective_to 없음), 참여 행 9개",
      `select 1 from public.tickets t where t.id = $1 and t.status = 'active' and t.remaining_sessions = 7
          and (select count(*) from public.fixed_schedules f where f.ticket_id = t.id and f.effective_to is null) = 1
          and (select count(*) from public.session_attendees a where a.ticket_id = t.id) = 9`,
      [TK.ACT],
    ],
    [
      "TR.WD: users withdrawn, 프로필 approved·is_pilot",
      `select 1 from public.users u join public.trainer_profiles tp on tp.user_id = u.id
        where u.id = $1 and u.status = 'withdrawn' and tp.approval_status = 'approved' and tp.is_pilot`,
      [TR.WD],
    ],
    [
      "ST.F ↔ PILOT: pilot_free 수강 관계에 끝난 수강권 하나",
      `select 1 from public.tickets t where t.enrollment_id = $1 and t.status = 'ended' having count(*) = 1`,
      [EN.F_PILOT],
    ],
  ])("%s", async (_name, sql, params) => {
    expect(await exists(sql, params as unknown[])).toBe("allow");
  });
});

// ===========================================================================
// 1·2·3·5 파일럿 발급
// ===========================================================================

describe("#82 완료 조건 1·3·5 파일럿 트레이너가 발급하면 수강권·고정 일정·회차 8개·참여 행·알림 행이 생긴다 — PLT-03, STL-06, SCH-01, PAY-05", () => {
  const EXPECTED_STARTS = [
    "2026-12-17T19:00:00+09:00",
    "2026-12-21T10:00:00+09:00",
    "2026-12-24T19:00:00+09:00",
    "2026-12-28T10:00:00+09:00",
    "2026-12-31T19:00:00+09:00",
    "2027-01-04T10:00:00+09:00",
    "2027-01-07T19:00:00+09:00",
    "2027-01-11T10:00:00+09:00",
  ];

  it.each(["pglite", "postgres.js"] as const)(
    "PLT-03 STL-06 [%s] 수강권 1개: 상품·결제·반 없음, private·regular, 8/8회, 0원, fee_rate 없음, active, end_reason 없음",
    async (driver) => {
      await inWorld(async (ctx) => {
        const ticketId = okTicket(await ctx.call(TR.PILOT, issue()));
        const tickets = await ticketsOf(ctx, EN.A_PILOT);
        expect(tickets).toEqual([
          {
            id: ticketId,
            enrollment_id: EN.A_PILOT,
            product_id: null,
            payment_id: null,
            group_class_id: null,
            lesson_type: "private",
            ticket_type: "regular",
            total_sessions: 8,
            remaining_sessions: 8,
            price_paid: 0,
            fee_rate: null,
            valid_until: TODAY_PLUS_1Y,
            status: "active",
            end_reason: null,
          },
        ]);
      }, driver);
    },
  );

  it.each(["pglite", "postgres.js"] as const)(
    "SCH-01 [%s] 고정 일정 1개(effective_from = 시작일, effective_to 없음)와 요일·시각 2줄",
    async (driver) => {
      await inWorld(async (ctx) => {
        const ticketId = okTicket(await ctx.call(TR.PILOT, issue()));
        const schedules = await schedulesOf(ctx, ticketId);
        expect(schedules).toHaveLength(1);
        expect(schedules[0]).toMatchObject({ effective_from: TODAY, effective_to: null });
        expect(await slotsOf(ctx, schedules[0]?.id as string)).toEqual([
          { weekday: 1, start_time: "10:00" },
          { weekday: 4, start_time: "19:00" },
        ]);
      }, driver);
    },
  );

  it.each(["pglite", "postgres.js"] as const)(
    "SCH-01 [%s] 회차 8개(regular·offline·scheduled, 50분, 그 트레이너·고정 일정)와 회차마다 참여 행(그 수강권·학생, none, 미차감)",
    async (driver) => {
      await inWorld(async (ctx) => {
        const ticketId = okTicket(await ctx.call(TR.PILOT, issue()));
        const schedule = (await schedulesOf(ctx, ticketId))[0]?.id as string;
        const rows = await sessionsOf(ctx, ticketId);
        expect(rows).toHaveLength(8);
        expectNewSessions(rows, {
          starts: EXPECTED_STARTS,
          minutes: 50,
          trainer: TR.PILOT,
          schedule,
          student: ST.A,
        });
        // 회차 하나에 참여 행 하나(1:1)
        const per = await ctx.rows<{ n: number }>(
          `select count(*)::int as n from public.session_attendees a
            where a.session_id in (select session_id from public.session_attendees where ticket_id = $1)
            group by a.session_id`,
          [ticketId],
        );
        expect(per.every((r) => r.n === 1)).toBe(true);
      }, driver);
    },
  );

  it.each(["pglite", "postgres.js"] as const)(
    "PAY-05 [%s] 학생에게 schedule_set 알림 행 하나, payload { ticket_id }(문자열로 두 번 인코딩되지 않음), 읽지 않음",
    async (driver) => {
      await inWorld(async (ctx) => {
        const before = await notificationsOf(ctx, ST.A);
        const ticketId = okTicket(await ctx.call(TR.PILOT, issue()));
        const after = await notificationsOf(ctx, ST.A);
        expect(after.slice(before.length)).toEqual([
          { type: "schedule_set", payload: { ticket_id: ticketId }, read_at: null },
        ]);
        // 트레이너에게는 알림을 만들지 않는다
        expect(await notificationsOf(ctx, TR.PILOT)).toEqual([]);
      }, driver);
    },
  );

  // #84부터 발급(첫 끝나지 않은 수강권)이 tickets 트리거로 단체 채팅방·참여 행을 만든다(팀장 결정 2026-12-11 #84 (1),
  // 84-group-chat-trigger.test.ts 완료 조건 1). 그래서 chat_rooms·chat_members는 여기서 보지 않는다. 메시지는 그대로다.
  it("PLT-03 수강권·고정 일정·요일·회차·참여 행·알림(·#84 단체 채팅방) 말고는 바뀌지 않는다(수강 관계·결제·상품·메시지 그대로)", async () => {
    await inWorld(async (ctx) => {
      const untouched = [
        "users",
        "trainer_profiles",
        "lesson_products",
        "group_classes",
        "enrollments",
        "payments",
        "refund_requests",
        "refunds",
        "homeworks",
        "messages",
      ];
      const before = await snapshot(ctx.tx, untouched);
      okTicket(await ctx.call(TR.PILOT, issue()));
      expect(await snapshot(ctx.tx, untouched)).toEqual(before);
    });
  });

  it("PLT-03 횟수·길이·요일은 입력값대로: 3회, 90분, 일요일 하나(시작일 12/20) → 12/20·12/27·1/03 11:00, 90분", async () => {
    await inWorld(async (ctx) => {
      const ticketId = okTicket(
        await ctx.call(
          TR.PILOT,
          issue({
            session_count: 3,
            duration_min: 90,
            effective_from: "2026-12-20",
            slots: [{ weekday: 0, start_time: "11:00" }],
          }),
        ),
      );
      expect(await ticketRow(ctx, ticketId)).toMatchObject({
        total_sessions: 3,
        remaining_sessions: 3,
      });
      expect((await schedulesOf(ctx, ticketId))[0]?.effective_from).toBe("2026-12-20");
      const rows = await sessionsOf(ctx, ticketId);
      expect(rows.map((r) => r.starts_at)).toEqual(
        ["2026-12-20T11:00:00+09:00", "2026-12-27T11:00:00+09:00", "2027-01-03T11:00:00+09:00"].map(
          (s) => new Date(s).toISOString(),
        ),
      );
      expect(rows.every((r) => r.minutes === 90)).toBe(true);
    });
  });
});

describe("#82 완료 조건 2 valid_until = 발급일(Asia/Seoul)의 1년 뒤 같은 날짜, 2월 29일 → 2월 28일 — PLT-04", () => {
  it.each([
    ["2026-12-14 15:00 KST", NOW, TODAY, "2027-12-14"],
    [
      "2027-01-01 00:30 KST(UTC로는 12/31) → 서울 날짜 기준",
      new Date("2027-01-01T00:30:00+09:00"),
      "2027-01-01",
      "2028-01-01",
    ],
    [
      "2028-02-29 10:00 KST(윤일) → 2029-02-28",
      new Date("2028-02-29T10:00:00+09:00"),
      "2028-02-29",
      "2029-02-28",
    ],
    [
      "2028-02-29 00:10 KST(UTC로는 2/28) → 2029-02-28",
      new Date("2028-02-29T00:10:00+09:00"),
      "2028-02-29",
      "2029-02-28",
    ],
  ])("PLT-04 %s", async (_name, now, today, expected) => {
    await inWorld(async (ctx) => {
      const ticketId = okTicket(
        await ctx.call(
          TR.PILOT,
          issue({
            session_count: 2,
            effective_from: today,
            slots: [{ weekday: 3, start_time: "19:00" }],
          }),
          now,
        ),
      );
      expect((await ticketRow(ctx, ticketId))?.valid_until).toBe(expected);
    });
  });
});

// ===========================================================================
// 4 회차 시각 고르기
// ===========================================================================

describe("#82 완료 조건 4 시작일 이후 슬롯 중 지금보다 뒤인 것만 이른 순, 요일·시각은 Asia/Seoul — SCH-01", () => {
  it("SCH-01 오늘이 시작일이고 오늘 슬롯(월 10:00)이 지났으면 건너뛰고, 지나지 않았으면(월 16:00) 오늘부터 만든다", async () => {
    await inWorld(async (ctx) => {
      const ticketId = okTicket(
        await ctx.call(
          TR.PILOT,
          issue({
            session_count: 4,
            slots: [
              { weekday: 1, start_time: "16:00" },
              { weekday: 2, start_time: "08:00" },
            ],
          }),
        ),
      );
      // 화 08:00 KST는 UTC로 월 23:00이다. 요일을 UTC로 계산하면 어긋난다.
      expect((await sessionsOf(ctx, ticketId)).map((r) => r.starts_at)).toEqual(
        [
          "2026-12-14T16:00:00+09:00",
          "2026-12-15T08:00:00+09:00",
          "2026-12-21T16:00:00+09:00",
          "2026-12-22T08:00:00+09:00",
        ].map((s) => new Date(s).toISOString()),
      );
    });
  });

  it("SCH-01 새벽 슬롯(일 00:30)도 서울 날짜의 요일로 만든다", async () => {
    await inWorld(async (ctx) => {
      const ticketId = okTicket(
        await ctx.call(
          TR.PILOT,
          issue({ session_count: 2, slots: [{ weekday: 0, start_time: "00:30" }] }),
        ),
      );
      expect((await sessionsOf(ctx, ticketId)).map((r) => r.starts_at)).toEqual(
        ["2026-12-20T00:30:00+09:00", "2026-12-27T00:30:00+09:00"].map((s) =>
          new Date(s).toISOString(),
        ),
      );
    });
  });

  it("SCH-01 슬롯이 지금과 같은 시각(월 15:00)이면 '지금보다 뒤'가 아니라 건너뛴다", async () => {
    await inWorld(async (ctx) => {
      const ticketId = okTicket(
        await ctx.call(
          TR.PILOT,
          issue({ session_count: 1, slots: [{ weekday: 1, start_time: "15:00" }] }),
        ),
      );
      expect((await sessionsOf(ctx, ticketId)).map((r) => r.starts_at)).toEqual([
        new Date("2026-12-21T15:00:00+09:00").toISOString(),
      ]);
    });
  });
});

// ===========================================================================
// 6 이미 발급됨 · 동시 호출
// ===========================================================================

describe("#82 완료 조건 6 같은 수강 관계로 두 번 부르면 한 벌만, 나중 것은 already_issued — PLT-03", () => {
  it("PLT-03 이어서 두 번: 두 번째는 already_issued이고 아무것도 쓰지 않는다", async () => {
    await inWorld(async (ctx) => {
      okTicket(await ctx.call(TR.PILOT, issue({ enrollment_id: EN.B_PILOT })));
      await expectRejected(
        ctx,
        TR.PILOT,
        issue({ enrollment_id: EN.B_PILOT, session_count: 4, effective_from: "2026-12-20" }),
        ["already_issued"],
      );
      expect(await ticketsOf(ctx, EN.B_PILOT)).toHaveLength(1);
    });
  });

  it("PLT-03 수강권이 모두 끝난 pilot_free 수강 관계에도 다시 발급하지 않는다(이번 범위 밖, 팀장 결정 (7))", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, TR.PILOT, issue({ enrollment_id: EN.F_PILOT }), [
        "already_issued",
        "not_found",
      ]);
    });
  });

  describe("동시에 두 번(커밋하는 연결)", () => {
    let fresh: PGlite;
    beforeAll(async () => {
      fresh = await createBundle82Db();
    });
    afterAll(async () => {
      await fresh?.close();
    });
    it("PLT-03 두 호출을 함께: 하나만 ok, 나머지는 already_issued. 수강권·고정 일정·회차·알림이 한 벌", async () => {
      const setFixedSchedule = await loadSetFixedSchedule();
      const scheduleDb = committingDb(fresh);
      const body = issue({ enrollment_id: EN.B_PILOT });
      const results = await Promise.all([
        setFixedSchedule({ db: scheduleDb }, { callerId: TR.PILOT, body, now: NOW }),
        setFixedSchedule({ db: scheduleDb }, { callerId: TR.PILOT, body, now: NOW }),
      ]);
      const kinds = results.map((r) => (r.ok ? "ok" : r.error)).sort();
      expect(kinds).toEqual(["already_issued", "ok"]);
      const count = async (sql: string) =>
        (await fresh.query<{ n: number }>(sql, [EN.B_PILOT])).rows[0]?.n;
      expect(
        await count(`select count(*)::int as n from public.tickets where enrollment_id = $1`),
      ).toBe(1);
      expect(
        await count(
          `select count(*)::int as n from public.fixed_schedules f join public.tickets t on t.id = f.ticket_id where t.enrollment_id = $1`,
        ),
      ).toBe(1);
      expect(
        await count(
          `select count(*)::int as n from public.session_attendees a join public.tickets t on t.id = a.ticket_id where t.enrollment_id = $1`,
        ),
      ).toBe(8);
      expect(
        (
          await fresh.query<{ n: number }>(
            `select count(*)::int as n from public.notifications where user_id = $1 and type = 'schedule_set'`,
            [ST.B],
          )
        ).rows[0]?.n,
      ).toBe(1);
    });
  });
});

// ===========================================================================
// 7·8 부를 수 없는 사람·대상
// ===========================================================================

describe("#82 완료 조건 7 파일럿이 해제된 트레이너는 발급할 수 없다(not_pilot) — PLT-05", () => {
  it("PLT-05 is_pilot = false 트레이너가 자기 pilot_free 수강 관계(수강권 없음)로 부르면 not_pilot, 아무것도 쓰지 않는다", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, TR.UNPILOT, issue({ enrollment_id: EN.A_UNPILOT }), ["not_pilot"]);
    });
  });
});

describe("#82 완료 조건 8 남의·조건에 맞지 않는 수강 관계, 부를 수 없는 사람은 실패하고 아무것도 쓰지 않는다 — PLT-03, SCH-03", () => {
  it("SCH-03 다른 트레이너의 수강 관계와 없는 수강 관계는 같은 오류(not_found), 결과 객체도 같다", async () => {
    await inWorld(async (ctx) => {
      const others = await expectRejected(ctx, TR.PILOT, issue({ enrollment_id: EN.D_PILOT2 }), [
        "not_found",
      ]);
      const missing = await expectRejected(ctx, TR.PILOT, issue({ enrollment_id: uuid82(999) }), [
        "not_found",
      ]);
      expect(others).toEqual(missing);
    });
  });
  it.each([
    ["pilot_free = false 수강 관계(marketplace)", TR.PILOT, EN.C_PILOT, ["not_found"]],
    ["탈퇴한 학생의 pilot_free 수강 관계", TR.PILOT, EN.WD_PILOT, ["not_found"]],
    [
      "정지된(suspended) 파일럿 트레이너",
      TR.SUSP,
      EN.A_SUSP,
      ["not_pilot", "not_found", "not_trainer"],
    ],
    [
      "승인 전(pending) 파일럿 트레이너",
      TR.PEND,
      EN.A_PEND,
      ["not_pilot", "not_found", "not_trainer"],
    ],
    ["탈퇴한 트레이너(프로필은 approved·is_pilot)", TR.WD, EN.A_WD, ["not_trainer", "not_found"]],
    ["학생이 부름", ST.A, EN.A_PILOT, ["not_trainer"]],
    ["운영자가 부름", SEED.admin, EN.A_PILOT, ["not_trainer"]],
  ])("PLT-03 %s → 실패", async (_name, caller, enrollmentId, codes) => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, caller as string, issue({ enrollment_id: enrollmentId }), codes);
    });
  });
  it("PLT-03 로그인하지 않음 → unauthenticated", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, null, issue(), ["unauthenticated"]);
    });
  });
});

// ===========================================================================
// 9 입력값
// ===========================================================================

describe("#82 완료 조건 9 입력값 오류는 아무것도 쓰지 않는다(invalid_request) — SCH-01, PLT-03", () => {
  it.each([
    ["슬롯 0개", { slots: [] }],
    [
      "같은 요일·시각 중복",
      {
        slots: [
          { weekday: 4, start_time: "19:00" },
          { weekday: 4, start_time: "19:00" },
        ],
      },
    ],
    ["시각에 초", { slots: [{ weekday: 4, start_time: "19:00:30" }] }],
    ["시각이 범위 밖(25:00)", { slots: [{ weekday: 4, start_time: "25:00" }] }],
    ["요일 7", { slots: [{ weekday: 7, start_time: "19:00" }] }],
    ["요일 -1", { slots: [{ weekday: -1, start_time: "19:00" }] }],
    ["시작일이 오늘(Asia/Seoul)보다 앞", { effective_from: "2026-12-13" }],
    ["시작일 형식이 날짜가 아님", { effective_from: "12/20" }],
    ["횟수 0", { session_count: 0 }],
    ["횟수 101", { session_count: 101 }],
    ["횟수가 정수가 아님", { session_count: 2.5 }],
    ["길이 9", { duration_min: 9 }],
    ["길이 241", { duration_min: 241 }],
    ["길이가 정수가 아님", { duration_min: 30.5 }],
    ["횟수 없음", { session_count: undefined }],
    ["길이 없음", { duration_min: undefined }],
    ["slots가 배열이 아님", { slots: "월 10:00" }],
    ["모르는 mode", { mode: "regroup" }],
  ])("SCH-01 %s", async (_name, patch) => {
    await inWorld(async (ctx) => {
      const body: Record<string, unknown> = issue(patch as Record<string, unknown>);
      for (const [k, v] of Object.entries(body)) if (v === undefined) delete body[k];
      await expectRejected(ctx, TR.PILOT, body, ["invalid_request"]);
    });
  });
  it.each([
    ["null", null],
    ["문자열", "issue"],
    ["배열", [issue()]],
  ])("SCH-01 body 모양이 틀림(%s) → invalid_request", async (_name, body) => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, TR.PILOT, body, ["invalid_request"]);
    });
  });
  it("SCH-01 시작일 판정은 Asia/Seoul: 2027-01-01 00:30 KST에 시작일 2026-12-31은 오류, 2027-01-01은 된다", async () => {
    const now = new Date("2027-01-01T00:30:00+09:00");
    await inWorld(async (ctx) => {
      await expectRejected(
        ctx,
        TR.PILOT,
        issue({ effective_from: "2026-12-31" }),
        ["invalid_request"],
        now,
      );
      okTicket(await ctx.call(TR.PILOT, issue({ effective_from: "2027-01-01" }), now));
    });
  });
  it("SCH-01 경계값은 된다: 횟수 1·길이 10, 횟수 100·길이 240(하루 두 번 매일)", async () => {
    await inWorld(async (ctx) => {
      const one = okTicket(
        await ctx.call(
          TR.PILOT,
          issue({ enrollment_id: EN.A_PILOT, session_count: 1, duration_min: 10 }),
        ),
      );
      expect((await sessionsOf(ctx, one)).map((r) => r.minutes)).toEqual([10]);
      const slots = [0, 1, 2, 3, 4, 5, 6].flatMap((weekday) => [
        { weekday, start_time: "07:00" },
        { weekday, start_time: "20:00" },
      ]);
      const hundred = okTicket(
        await ctx.call(
          TR.PILOT,
          issue({ enrollment_id: EN.B_PILOT, session_count: 100, duration_min: 240, slots }),
        ),
      );
      const rows = await sessionsOf(ctx, hundred);
      expect(rows).toHaveLength(100);
      expect(rows.every((r) => r.minutes === 240)).toBe(true);
      expect(await ticketRow(ctx, hundred)).toMatchObject({
        total_sessions: 100,
        remaining_sessions: 100,
      });
    });
  });
  it("PLT-03 클라이언트가 보낸 금액·수수료율·상태·상품·유효기간·횟수 같은 값은 쓰이지 않는다", async () => {
    await inWorld(async (ctx) => {
      const ticketId = okTicket(
        await ctx.call(
          TR.PILOT,
          issue({
            price_paid: 50000,
            fee_rate: 0.2,
            status: "waiting_schedule",
            product_id: uuid82(48),
            payment_id: uuid82(999),
            valid_until: "2030-01-01",
            total_sessions: 99,
            remaining_sessions: 99,
            lesson_type: "group",
            ticket_type: "single",
            group_class_id: uuid82(998),
            end_reason: "expired",
          }),
        ),
      );
      expect(await ticketRow(ctx, ticketId)).toMatchObject({
        product_id: null,
        payment_id: null,
        group_class_id: null,
        lesson_type: "private",
        ticket_type: "regular",
        total_sessions: 8,
        remaining_sessions: 8,
        price_paid: 0,
        fee_rate: null,
        valid_until: TODAY_PLUS_1Y,
        status: "active",
        end_reason: null,
      });
    });
  });
});

// ===========================================================================
// 10 유효기간 넘음
// ===========================================================================

describe("#82 완료 조건 10 마지막 회차 날짜가 valid_until보다 뒤면 exceeds_valid_until — PLT-04", () => {
  it("PLT-04 주 1회 100회 → exceeds_valid_until, 아무것도 쓰지 않는다", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(
        ctx,
        TR.PILOT,
        issue({ session_count: 100, slots: [{ weekday: 2, start_time: "19:00" }] }),
        ["exceeds_valid_until"],
      );
    });
  });
  it("PLT-04 경계: 매주 화 19:00 53회는 마지막이 2027-12-14(= valid_until)라 되고, 54회는 넘어서 오류", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(
        ctx,
        TR.PILOT,
        issue({ session_count: 54, slots: [{ weekday: 2, start_time: "19:00" }] }),
        ["exceeds_valid_until"],
      );
      const ticketId = okTicket(
        await ctx.call(
          TR.PILOT,
          issue({ session_count: 53, slots: [{ weekday: 2, start_time: "19:00" }] }),
        ),
      );
      const rows = await sessionsOf(ctx, ticketId);
      expect(rows).toHaveLength(53);
      expect(rows[52]?.starts_at).toBe(new Date("2027-12-14T19:00:00+09:00").toISOString());
    });
  });
  it("PLT-04 마지막 날짜는 Asia/Seoul로 본다: 2027-12-15 00:30 KST(UTC로는 12/14)는 넘는다", async () => {
    await inWorld(async (ctx) => {
      // 수 00:30 슬롯: 2026-12-16부터 매주. 53회째가 2027-12-15 00:30 KST(UTC로는 12/14 15:30)라 valid_until(12/14)보다 뒤다
      await expectRejected(
        ctx,
        TR.PILOT,
        issue({ session_count: 53, slots: [{ weekday: 3, start_time: "00:30" }] }),
        ["exceeds_valid_until"],
      );
    });
  });
});

// ===========================================================================
// 11 결제한 수강권의 첫 일정
// ===========================================================================

describe("#82 완료 조건 11 waiting_schedule 1:1 정기권의 첫 일정 — SCH-01, PAY-05", () => {
  const STARTS = [
    "2026-12-16T18:00:00+09:00",
    "2026-12-19T11:00:00+09:00",
    "2026-12-23T18:00:00+09:00",
    "2026-12-26T11:00:00+09:00",
  ];
  it.each(["pglite", "postgres.js"] as const)(
    "SCH-01 PAY-05 [%s] 회차 4개(상품 길이 60분)·참여 행, 수강권 active(남은 4 그대로), 고정 일정, schedule_set 알림",
    async (driver) => {
      await inWorld(async (ctx) => {
        const before = await ticketRow(ctx, TK.WAIT);
        const notesBefore = await notificationsOf(ctx, ST.E);
        // body의 duration_min·session_count는 첫 일정에서 쓰지 않는다(상품 길이·남은 횟수)
        const result = await ctx.call(
          TR.NORMAL,
          first(TK.WAIT, { duration_min: 30, session_count: 2 }),
        );
        expect(okTicket(result)).toBe(TK.WAIT);
        expect(await ticketRow(ctx, TK.WAIT)).toEqual({ ...before, status: "active" });
        const schedules = await schedulesOf(ctx, TK.WAIT);
        expect(schedules).toHaveLength(1);
        expect(schedules[0]).toMatchObject({ effective_from: "2026-12-16", effective_to: null });
        expect(await slotsOf(ctx, schedules[0]?.id as string)).toEqual([
          { weekday: 3, start_time: "18:00" },
          { weekday: 6, start_time: "11:00" },
        ]);
        expectNewSessions(await sessionsOf(ctx, TK.WAIT), {
          starts: STARTS,
          minutes: 60,
          trainer: TR.NORMAL,
          schedule: schedules[0]?.id as string,
          student: ST.E,
        });
        expect((await notificationsOf(ctx, ST.E)).slice(notesBefore.length)).toEqual([
          { type: "schedule_set", payload: { ticket_id: TK.WAIT }, read_at: null },
        ]);
      }, driver);
    },
  );
  it("SCH-01 정지된 트레이너도 첫 일정을 넣는다(수업은 이어 간다)", async () => {
    await inWorld(async (ctx) => {
      expect(okTicket(await ctx.call(TR.SUSP, first(TK.S_WAIT)))).toBe(TK.S_WAIT);
      expect((await ticketRow(ctx, TK.S_WAIT))?.status).toBe("active");
      expect(await sessionsOf(ctx, TK.S_WAIT)).toHaveLength(4);
    });
  });
  it.each([
    ["그룹 정기권", TK.WAIT_GROUP],
    ["일회권", TK.WAIT_SINGLE],
    ["active 정기권", TK.ACT],
    ["ended 정기권", TK.ENDED],
    ["없는 수강권", uuid82(999)],
  ])("SCH-01 %s에 첫 일정 → not_found, 아무것도 쓰지 않는다", async (_name, ticketId) => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, TR.NORMAL, first(ticketId), ["not_found"]);
    });
  });
  it("SCH-03 다른 트레이너의 수강권은 없는 수강권과 같은 결과", async () => {
    await inWorld(async (ctx) => {
      const others = await expectRejected(ctx, TR.PILOT, first(TK.WAIT), ["not_found"]);
      const missing = await expectRejected(ctx, TR.PILOT, first(uuid82(999)), ["not_found"]);
      expect(others).toEqual(missing);
    });
  });
  it("SCH-01 첫 일정도 입력 검사와 유효기간을 본다", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, TR.NORMAL, first(TK.WAIT, { slots: [] }), ["invalid_request"]);
      await expectRejected(ctx, TR.NORMAL, first(TK.WAIT, { effective_from: "2026-12-13" }), [
        "invalid_request",
      ]);
      // 남은 4회를 2027-11-29 이후 월요일에만: 12/06이 valid_until(2027-12-01)보다 뒤
      await expectRejected(
        ctx,
        TR.NORMAL,
        first(TK.WAIT, {
          effective_from: "2027-11-15",
          slots: [{ weekday: 1, start_time: "18:00" }],
        }),
        ["exceeds_valid_until"],
      );
    });
  });
});

// ===========================================================================
// 12·13·14 수정
// ===========================================================================

describe("#82 완료 조건 12·13·14 active 1:1 정기권 일정 수정 — SCH-04, ATT-02", () => {
  it.each(["pglite", "postgres.js"] as const)(
    "SCH-04 [%s] 적용일 = 오늘: 지금 이후의 regular·scheduled·none·미차감 회차 3개만 지우고 새 요일(목 20:00)로 3개, 길이는 지운 것 중 가장 이른 회차(40분)",
    async (driver) => {
      await inWorld(async (ctx) => {
        okTicket(await ctx.call(TR.NORMAL, change(TK.ACT)));
        const schedules = await schedulesOf(ctx, TK.ACT);
        const fresh = schedules.find((s) => s.id !== FS.ACT);
        if (!fresh) throw new Error("새 고정 일정이 없다");
        const gone = await ctx.rows<{ id: string }>(
          `select id from public.lesson_sessions where id = any($1::uuid[])`,
          [ACT_DELETABLE_FROM_TODAY],
        );
        expect(gone).toEqual([]);
        const goneAttendees = await ctx.rows<{ id: string }>(
          `select id from public.session_attendees where session_id = any($1::uuid[])`,
          [ACT_DELETABLE_FROM_TODAY],
        );
        expect(goneAttendees).toEqual([]);
        const created = (await sessionsOf(ctx, TK.ACT)).filter(
          (r) => r.fixed_schedule_id === fresh.id,
        );
        expectNewSessions(created, {
          starts: [
            "2026-12-17T20:00:00+09:00",
            "2026-12-24T20:00:00+09:00",
            "2026-12-31T20:00:00+09:00",
          ],
          minutes: 40,
          trainer: TR.NORMAL,
          schedule: fresh.id,
          student: ST.E,
        });
      }, driver);
    },
  );

  it("SCH-04 ATT-02 지난 회차·오늘 이미 시작한 회차·차감된 회차·사전 취소·canceled·보강 회차는 그대로, remaining_sessions와 수강권은 그대로", async () => {
    await inWorld(async (ctx) => {
      const keptBefore = await rawSessions(ctx, ACT_KEPT);
      const ticketBefore = await ticketRow(ctx, TK.ACT);
      okTicket(await ctx.call(TR.NORMAL, change(TK.ACT)));
      expect(await rawSessions(ctx, ACT_KEPT)).toEqual(keptBefore);
      expect(await ticketRow(ctx, TK.ACT)).toEqual(ticketBefore);
      // 모두 합쳐: 남은 회차 9 - 3 + 3
      expect(await sessionsOf(ctx, TK.ACT)).toHaveLength(9);
    });
  });

  it("SCH-04 같은 학생의 다른 수강권(TK.FUT·TK.SHORT) 회차와 다른 트레이너 회차는 그대로", async () => {
    await inWorld(async (ctx) => {
      const others = [...LS.FUT, LS.SH0, ...LS.SH, ...LS.S, ...LS.U, ...LS.W];
      const before = await rawSessions(ctx, others);
      okTicket(await ctx.call(TR.NORMAL, change(TK.ACT)));
      expect(await rawSessions(ctx, others)).toEqual(before);
    });
  });

  it("SCH-04 적용일 12/30(미래): 그날 0시 이후 회차만(1/05·1/12) 지우고 12/31·1/07 20:00으로, 길이는 지운 것 중 가장 이른 1/05의 50분. 12/15 회차는 그대로", async () => {
    await inWorld(async (ctx) => {
      const before = await rawSessions(ctx, [LS.ACT4, LS.ACT7]);
      okTicket(await ctx.call(TR.NORMAL, change(TK.ACT, { effective_from: "2026-12-30" })));
      expect(await rawSessions(ctx, [LS.ACT4, LS.ACT7])).toEqual(before);
      const gone = await ctx.rows(
        `select id from public.lesson_sessions where id = any($1::uuid[])`,
        [[LS.ACT8, LS.ACT9]],
      );
      expect(gone).toEqual([]);
      const fresh = (await schedulesOf(ctx, TK.ACT)).find((s) => s.id !== FS.ACT);
      const created = (await sessionsOf(ctx, TK.ACT)).filter(
        (r) => r.fixed_schedule_id === fresh?.id,
      );
      expectNewSessions(created, {
        starts: ["2026-12-31T20:00:00+09:00", "2027-01-07T20:00:00+09:00"],
        minutes: 50,
        trainer: TR.NORMAL,
        schedule: fresh?.id as string,
        student: ST.E,
      });
    });
  });

  it("SCH-04 적용일 = 오늘이면 오늘 지금 이후 슬롯(월 18:00)부터 다시 만든다", async () => {
    await inWorld(async (ctx) => {
      okTicket(
        await ctx.call(
          TR.NORMAL,
          change(TK.SHORT, { slots: [{ weekday: 1, start_time: "18:00" }] }),
        ),
      );
      const fresh = (await schedulesOf(ctx, TK.SHORT)).find((s) => s.id !== FS.SHORT);
      const created = (await sessionsOf(ctx, TK.SHORT)).filter(
        (r) => r.fixed_schedule_id === fresh?.id,
      );
      expectNewSessions(created, {
        starts: [
          "2026-12-14T18:00:00+09:00",
          "2026-12-21T18:00:00+09:00",
          "2026-12-28T18:00:00+09:00",
        ],
        minutes: 60,
        trainer: TR.NORMAL,
        schedule: fresh?.id as string,
        student: ST.E,
      });
    });
  });

  it("SCH-04 기존 일정 effective_to = 적용일 전날, 새 일정 effective_from = 적용일·effective_to 없음, 새 요일 줄. 기존 요일 줄은 그대로", async () => {
    await inWorld(async (ctx) => {
      okTicket(await ctx.call(TR.NORMAL, change(TK.ACT, { effective_from: "2026-12-30" })));
      const schedules = await schedulesOf(ctx, TK.ACT);
      expect(
        schedules.map(({ id, effective_from, effective_to }) => ({
          id,
          effective_from,
          effective_to,
        })),
      ).toEqual([
        { id: FS.ACT, effective_from: "2026-12-01", effective_to: "2026-12-29" },
        { id: expect.any(String), effective_from: "2026-12-30", effective_to: null },
      ]);
      expect(await slotsOf(ctx, FS.ACT)).toEqual([{ weekday: 2, start_time: "19:00" }]);
      expect(await slotsOf(ctx, schedules[1]?.id as string)).toEqual([
        { weekday: 4, start_time: "20:00" },
      ]);
    });
  });

  it("SCH-04 기존 일정이 아직 시작 전(effective_from 12/21)이고 적용일이 오늘이면 effective_to = 기존 effective_from, 회차 4개를 금 18:00(60분)으로", async () => {
    await inWorld(async (ctx) => {
      okTicket(
        await ctx.call(TR.NORMAL, change(TK.FUT, { slots: [{ weekday: 5, start_time: "18:00" }] })),
      );
      const schedules = await schedulesOf(ctx, TK.FUT);
      const old = schedules.find((s) => s.id === FS.FUT);
      const fresh = schedules.find((s) => s.id !== FS.FUT);
      expect(old).toMatchObject({ effective_from: "2026-12-21", effective_to: "2026-12-21" });
      expect(fresh).toMatchObject({ effective_from: TODAY, effective_to: null });
      const rows = await sessionsOf(ctx, TK.FUT);
      expect(
        rows.map((r) => r.id).filter((x) => (LS.FUT as readonly string[]).includes(x)),
      ).toEqual([]);
      expectNewSessions(rows, {
        starts: [
          "2026-12-18T18:00:00+09:00",
          "2026-12-25T18:00:00+09:00",
          "2027-01-01T18:00:00+09:00",
          "2027-01-08T18:00:00+09:00",
        ],
        minutes: 60,
        trainer: TR.NORMAL,
        schedule: fresh?.id as string,
        student: ST.E,
      });
    });
  });

  it.each(["pglite", "postgres.js"] as const)(
    "SCH-04 [%s] 학생에게 schedule_changed 알림 행 하나, payload { ticket_id }",
    async (driver) => {
      await inWorld(async (ctx) => {
        const before = await notificationsOf(ctx, ST.E);
        okTicket(await ctx.call(TR.NORMAL, change(TK.ACT)));
        expect((await notificationsOf(ctx, ST.E)).slice(before.length)).toEqual([
          { type: "schedule_changed", payload: { ticket_id: TK.ACT }, read_at: null },
        ]);
      }, driver);
    },
  );
});

// ===========================================================================
// 15 수정할 수 있는 사람·없는 경우
// ===========================================================================

describe("#82 완료 조건 15 수정 권한과 실패 — SCH-03, SCH-04", () => {
  it("SCH-03 정지된 트레이너도 수정한다(회차 2개 → 목 18:00 2개, 60분)", async () => {
    await inWorld(async (ctx) => {
      okTicket(
        await ctx.call(TR.SUSP, change(TK.S_ACT, { slots: [{ weekday: 4, start_time: "18:00" }] })),
      );
      const fresh = (await schedulesOf(ctx, TK.S_ACT)).find((s) => s.id !== FS.S_ACT);
      expectNewSessions(await sessionsOf(ctx, TK.S_ACT), {
        starts: ["2026-12-17T18:00:00+09:00", "2026-12-24T18:00:00+09:00"],
        minutes: 60,
        trainer: TR.SUSP,
        schedule: fresh?.id as string,
        student: ST.F,
      });
    });
  });
  it("PLT-05 파일럿이 해제된 트레이너도 이미 발급된 수강권 일정을 수정한다", async () => {
    await inWorld(async (ctx) => {
      okTicket(await ctx.call(TR.UNPILOT, change(TK.U_ACT)));
      expect(await sessionsOf(ctx, TK.U_ACT)).toHaveLength(2);
      expect(
        (await schedulesOf(ctx, TK.U_ACT)).filter((s) => s.effective_to === null),
      ).toHaveLength(1);
    });
  });
  it.each([
    ["탈퇴한 트레이너", TR.WD, change(TK.W_ACT), ["not_trainer", "not_found"]],
    ["다른 트레이너의 수강권", TR.PILOT, change(TK.ACT), ["not_found"]],
    ["ended 수강권", TR.NORMAL, change(TK.ENDED), ["not_found"]],
    ["waiting_schedule 수강권(첫 일정이 아님)", TR.NORMAL, change(TK.WAIT), ["not_found"]],
    ["학생이 부름", ST.E, change(TK.ACT), ["not_trainer"]],
    [
      "적용일이 오늘보다 앞",
      TR.NORMAL,
      change(TK.ACT, { effective_from: "2026-12-13" }),
      ["invalid_request"],
    ],
    ["슬롯 0개", TR.NORMAL, change(TK.ACT, { slots: [] }), ["invalid_request"]],
    [
      "새 회차가 valid_until(2027-01-01)을 넘음",
      TR.NORMAL,
      change(TK.SHORT, { slots: [{ weekday: 0, start_time: "10:00" }] }),
      ["exceeds_valid_until"],
    ],
  ])("SCH-04 %s → 실패, 아무것도 바뀌지 않는다", async (_name, caller, body, codes) => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, caller as string, body, codes as string[]);
    });
  });
  it("SCH-04 로그인하지 않음 → unauthenticated", async () => {
    await inWorld(async (ctx) => {
      await expectRejected(ctx, null, change(TK.ACT), ["unauthenticated"]);
    });
  });
  it("SCH-03 남의 수강권 수정과 없는 수강권 수정은 같은 결과", async () => {
    await inWorld(async (ctx) => {
      const others = await expectRejected(ctx, TR.PILOT, change(TK.ACT), ["not_found"]);
      const missing = await expectRejected(ctx, TR.PILOT, change(uuid82(999)), ["not_found"]);
      expect(others).toEqual(missing);
    });
  });
});
